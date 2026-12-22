const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");

module.exports = async function checkRecovery({ request, inbox, db, origin, baseURL, connect, secret, remoteConnect }) {
    const password = randomBytes(16).toString("hex");
    const email = "recover@example.test";
    const owner = { email, username: "RecoverTest", password: await bcrypt.hash(password, 10), emailVerifiedAt: new Date() };
    const users = db.collection("users");
    const id = String((await users.insertOne(owner)).insertedId);
    const legacy = { email: "old@example.test", username: "LegacyReset", password: owner.password };
    await users.insertOne(legacy);
    const start = value => request("/api/auth/recovery/start", "POST", { email: value });
    const confirm = (token, value, account = id) => request("/api/auth/recovery/confirm", "POST", { id: account, token, password: value });
    const login = (email, password) => request("/api/auth/login", "POST", { email, password });
    const web = (action, body, cookie) => fetch(baseURL + "/api/auth/web/" + action, {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "X-ChatNOVA-Web": "1", ...(cookie && { Cookie: cookie }) },
        body: JSON.stringify(body || {})
    });
    const oldLogin = await web("login", { email, password });
    const cookie = oldLogin.headers.get("set-cookie").split(";")[0];
    const oldWeb = (await oldLogin.json()).token;
    const bearer = (await (await login(email, password)).json()).token;
    const unrelated = (await (await login(legacy.email, password)).json()).token;
    const oldJWT = jwt.sign({ userId: id }, secret, { expiresIn: "7d" });
    const socket = await connect(oldWeb);
    const remote = await remoteConnect(bearer);
    const bystander = await connect(unrelated);
    assert.ok(socket && remote && bystander);
    // Pre-02E device sessions do not have an authVersion field.
    await db.collection("devicesessions").updateMany({ userId: new ObjectId(id) }, { $unset: { authVersion: 1 } });
    const first = await start(email.toUpperCase());
    assert.equal(first.status, 202);
    const generic = await first.json();
    for (const address of ["absent@example.test", legacy.email]) assert.deepEqual(await (await start(address)).json(), generic);
    assert.equal((await users.findOne({ email: legacy.email })).recovery, undefined);
    const verify = code => request("/api/auth/recovery/verify", "POST", { email, code });
    const code = await inbox.wait(email);
    const record = (await users.findOne({ email })).recovery;
    assert.ok(record.codeDigest && !record.digest && !record.code);
    assert.equal(+record.expiresAt - +record.lastQueuedAt, 15 * 60_000);
    assert.equal((await start(email)).status, 202);
    assert.equal(+(await users.findOne({ email })).recovery.lastQueuedAt, +record.lastQueuedAt);
    const incorrect = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) assert.equal((await verify(incorrect)).status, 400);
    assert.equal((await verify(code)).status, 400);
    const resendOffset = inbox.messages.length;
    await users.updateOne({ email }, { $set: { "recovery.lastQueuedAt": new Date(0) } });
    await start(email);
    const second = await inbox.wait(email, resendOffset);
    const { token } = await (await verify(second)).json();
    assert.ok(token);
    assert.equal((await verify(second)).status, 400);
    const next = randomBytes(16).toString("hex");
    assert.equal((await confirm(token, next, String(legacy._id))).status, 400);
    assert.equal((await confirm(token, password)).status, 400);
    assert.equal((await confirm(token, "🍎".repeat(19))).status, 400);
    await users.updateOne({ email }, { $set: { "recovery.expiresAt": new Date(0) } });
    assert.equal((await confirm(token, next)).status, 400);
    const offset = inbox.messages.length;
    await start(email);
    const fresh = (await (await verify(await inbox.wait(email, offset))).json()).token;
    assert.ok(fresh);
    const changedPass = randomBytes(16).toString("hex");
    const change = (proof, currentPassword = password, replacement = changedPass) => request("/api/users/me/password", "PUT", {
        currentPassword, newPassword: replacement, confirmPassword: replacement, token: proof
    }, bearer);
    assert.equal((await change()).status, 400);
    assert.equal((await change(fresh)).status, 400);
    const changeOffset = inbox.messages.length;
    const beginChange = () => request("/api/users/me/password/start", "POST", { email: legacy.email }, bearer);
    const checkChange = value => request("/api/users/me/password/verify", "POST", { code: value }, bearer);
    assert.equal((await beginChange()).status, 202);
    const mailCode = await inbox.wait(email, changeOffset);
    const challenge = (await users.findOne({ email })).passwordChange;
    assert.equal((await beginChange()).status, 202);
    assert.equal((await users.findOne({ email })).passwordChange.generation, challenge.generation);
    assert.equal((await request("/api/users/me/password/verify", "POST", { code: mailCode }, unrelated)).status, 400);
    assert.equal((await checkChange(mailCode === "123456" ? "123457" : "123456")).status, 400);
    const proof = (await (await checkChange(mailCode)).json()).token;
    assert.ok(proof);
    assert.equal((await checkChange(mailCode)).status, 400);
    assert.equal((await change(proof, "incorrect")).status, 401);
    assert.equal((await change(proof)).status, 200);
    assert.equal((await change(proof, changedPass, next)).status, 400);
    assert.equal((await confirm(fresh, next)).status, 400);

    const newestOffset = inbox.messages.length;
    await start(email);
    const latest = (await (await verify(await inbox.wait(email, newestOffset))).json()).token;
    // Sixth start in the same mailbox window remains generic and cannot enqueue another mail.
    await users.updateOne({ email }, { $set: { "recovery.lastQueuedAt": new Date(0) } });
    assert.deepEqual(await (await start(email)).json(), generic);
    assert.equal(+(await users.findOne({ email })).recovery.lastQueuedAt, 0);
    const deadline = () => ({ signal: AbortSignal.timeout(14000) });
    const ended = Promise.all([once(socket, "sessionRevoked", deadline()), once(remote, "sessionRevoked", deadline())]);
    const attempts = await Promise.all([confirm(latest, next), confirm(latest, next)]);
    assert.deepEqual(attempts.map(r => r.status).sort(), [200, 400]);
    await ended;
    assert.equal((await confirm(latest, next)).status, 400);
    assert.equal((await web("refresh", {}, cookie)).status, 401);
    for (const token of [oldJWT, oldWeb, bearer]) {
        assert.equal((await request("/api/users/me", "GET", undefined, token)).status, 401);
        assert.equal(await connect(token), null);
    }
    assert.equal((await login(email, changedPass)).status, 401);
    assert.ok(bystander.connected);
    assert.equal((await request("/api/users/me", "GET", undefined, unrelated)).status, 200);
    const active = await login(email, next);
    assert.equal(active.status, 200);
    const current = (await active.json()).token;
    const devices = await (await request("/api/auth/sessions", "GET", undefined, current)).json();
    assert.equal(devices.devices.length, 0);
    for (let i = 0; i < 60 && !inbox.messages.some(m => m.Subject === "Your ChatNOVA password was reset"); i++) await delay(50);
    assert.ok(inbox.messages.some(m => m.To[0].Email === email && m.Subject === "Your ChatNOVA password was reset"));
    assert.equal((await request("/api/users/me", "DELETE", { password: next }, current)).status, 200);
    assert.equal((await request("/api/users/me", "DELETE", { password }, unrelated)).status, 200);
};

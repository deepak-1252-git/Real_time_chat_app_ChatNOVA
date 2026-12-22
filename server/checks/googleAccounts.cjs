const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");

module.exports = async ({ parent, db, web, request, inbox, cookiePair, clientId, privateKey }) => {
    const users = db.collection("users");
    const email = "newaccount@gmail.com";
    const identity = { email, sub: "google-new" };
    const password = randomBytes(16).toString("hex");
    function sign(nonce, claims = {}) {
        return jwt.sign({ ...identity, email_verified: true, nonce, iss: "https://accounts.google.com",
            aud: clientId, exp: Math.floor(Date.now() / 1000) + 600, ...claims },
        privateKey, { algorithm: "RS256", keyid: "qa" });
    }
    async function begin(cookie) {
        const res = await web("google/begin", {}, cookie);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.clientId, clientId);
        assert.match(res.headers.get("set-cookie"), /HttpOnly.*SameSite=Strict/);
        return { nonce: data.nonce, cookie: cookiePair(res) };
    }
    const finish = ({ nonce, cookie }, claims, rememberMe = false) =>
        web("google", { credential: sign(nonce, claims), rememberMe }, cookie);
    const me = token => request("/api/users/me", "GET", null, token);
    const deletion = token => request("/api/users/me/google-delete", "POST", {}, token);
    const remove = (token, googleCredential) => request("/api/users/me", "DELETE", { googleCredential }, token);

    await parent.test("rejects invalid audience, issuer, signature, missing claims, wrong browser and stale challenges", async () => {
        const a = await begin();
        const b = await begin();
        for (const overrides of [{ aud: "another-client" }, { iss: "example.org" }, { sub: "" },
            { email_verified: false }, { nonce: "" }, { exp: Math.floor(Date.now() / 1000) - 3 }]) {
            assert.equal((await finish(a, overrides)).status, 401);
        }
        const parts = sign(a.nonce).split(".");
        parts[2] = (parts[2][0] === "a" ? "b" : "a") + parts[2].slice(1);
        assert.equal((await web("google", { credential: parts.join(".") }, a.cookie)).status, 401);
        assert.equal((await finish({ nonce: a.nonce })).status, 400);
        assert.equal((await finish({ nonce: a.nonce, cookie: b.cookie })).status, 401);
        assert.equal((await finish(b, { email: "thirdparty@example.test" })).status, 403);
        await db.collection("googlechallenges").updateMany({}, { $set: { expiresAt: new Date(0) } });
        assert.equal((await finish(a)).status, 401);
        assert.equal(await users.countDocuments({ googleSubject: identity.sub }), 0);
    });

    await parent.test("concurrent signups converge, one-use proof and both session durations", async () => {
        await db.collection("signuptickets").insertOne({ _id: email, expiresAt: new Date(Date.now() + 60000) });
        const first = await begin();
        const other = await begin(first.cookie);
        const [a, b] = await Promise.all([finish(first, { email: email.toUpperCase() }, true), finish(other)]);
        assert.equal(a.status, 200);
        assert.equal(b.status, 200);
        assert.equal((await finish(first)).status, 401);
        assert.match(a.headers.get("set-cookie"), /Expires=/);
        assert.doesNotMatch(b.headers.get("set-cookie"), /Expires=/);
        const aa = await a.json(), bb = await b.json();
        assert.equal(aa.user.id, bb.user.id);
        assert.equal(await users.countDocuments({ email }), 1);
        assert.equal(await db.collection("signuptickets").countDocuments({ _id: email }), 0);
        const user = await users.findOne({ email });
        assert.ok(user.emailVerifiedAt instanceof Date);
        assert.equal(user.googleSubject, identity.sub);
        assert.equal(user.password, undefined);
        assert.match(user.username, /^nova_[a-f0-9]{12}$/);
        for (const [token, days] of [[aa.token, 30], [bb.token, 7]]) {
            const row = await db.collection("devicesessions").findOne({ _id: new ObjectId(jwt.decode(token).sid) });
            assert.ok(Math.abs(row.expiresAt - row.createdAt - days * 86400000) < 5000);
        }
        assert.equal((await web("refresh", {}, cookiePair(a))).status, 200);
        const profile = (await (await me(bb.token)).json()).user;
        assert.equal(profile.hasPassword, false);
        assert.equal(profile.googleSubject, undefined);
        assert.equal((await finish(await begin(), { sub: "other-sub" })).status, 403);
        assert.equal((await finish(await begin(), { email: "other@gmail.com" })).status, 403);
    });

    await parent.test("keeps verified credentials, refuses unverified and ambiguous addresses", async () => {
        const hash = await bcrypt.hash(password, 4);
        await users.insertMany([
            { username: "Existing", email: "Existing@gmail.com", password: hash, emailVerifiedAt: new Date(), authVersion: 0 },
            { username: "Old", email: "old@gmail.com", password: hash },
            { username: "First", email: "dup@gmail.com", password: hash, emailVerifiedAt: new Date() },
            { username: "Second", email: "DUP@gmail.com", password: hash, emailVerifiedAt: new Date() }
        ]);
        for (const name of ["old", "dup"]) {
            assert.equal((await finish(await begin(), { email: name + "@gmail.com", sub: name })).status, 403);
            assert.equal(await users.countDocuments({ googleSubject: name }), 0);
        }
        const proof = await begin();
        const attempts = await Promise.all([0, 1].map(() => finish(proof, { email: "existing@gmail.com", sub: "existing" })));
        assert.deepEqual(attempts.map(r => r.status).sort(), [200, 401]);
        const linked = attempts.find(r => r.ok);
        assert.equal(linked.status, 200);
        const { token, user } = await linked.json();
        assert.equal(user.username, "Existing");
        assert.equal((await users.findOne({ googleSubject: "existing" })).password, hash);
        assert.equal((await deletion(token)).status, 403);
        assert.equal((await remove(token, sign("invalid"))).status, 400);
        const profile = (await (await me(token)).json()).user;
        assert.equal(profile.hasPassword, true);
        assert.equal(profile.password, undefined);
    });

    await parent.test("first password requires mailbox access and invalidates prior sessions", async () => {
        const { token } = await (await finish(await begin())).json();
        assert.equal((await web("login", { email, password })).status, 401);
        assert.equal((await request("/api/users/me/password", "PUT",
            { currentPassword: "old", newPassword: password, confirmPassword: password }, token)).status, 409);
        assert.equal((await request("/api/users/me", "DELETE", { password }, token)).status, 403);
        assert.equal((await request("/api/auth/recovery/start", "POST", { email })).status, 202);
        const code = await inbox.wait(email);
        const proof = await (await request("/api/auth/recovery/verify", "POST", { email, code })).json();
        assert.equal((await request("/api/auth/recovery/confirm", "POST", { ...proof, password })).status, 200);
        assert.equal((await me(token)).status, 401);
        assert.equal((await web("login", { email, password })).status, 200);
        assert.equal((await finish(await begin())).status, 200);
    });

    await parent.test("Workspace deletion requires same identity, session and fresh deletion proof", async () => {
        const account = { sub: "workspace-1", email: "delete@example.test", hd: "example.test" };
        const { token } = await (await finish(await begin(), account)).json();
        const other = await (await finish(await begin(), account)).json();
        const login = await begin();
        assert.equal((await remove(token, sign(login.nonce, account))).status, 403);
        const first = await (await deletion(token)).json();
        assert.equal((await remove(token, sign(first.nonce, { ...account, sub: "different" }))).status, 403);
        assert.equal((await remove(token, sign(first.nonce, account))).status, 403);
        const second = await (await deletion(token)).json();
        const proof = sign(second.nonce, account);
        assert.equal((await remove(other.token, proof)).status, 403);
        assert.equal((await me(token)).status, 200);
        assert.equal((await remove(token, proof)).status, 200);
        assert.equal((await me(other.token)).status, 401);
        assert.equal(await users.countDocuments({ email: account.email }), 0);
    });
};

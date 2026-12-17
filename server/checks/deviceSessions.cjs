// npm run test:checks uses a new database on the local test MongoDB for every run.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const net = require("node:net");
const { mkdtemp, readdir, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { setTimeout: delay } = require("node:timers/promises");
const { MongoClient, ObjectId } = require("mongodb");
const jwt = require("jsonwebtoken");
const { io } = require(require.resolve("socket.io-client", { paths: [path.resolve(__dirname, "../../client")] }));

async function unusedPort() {
    const probe = net.createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    return port;
}

test("ChatNOVA integration checks through HTTP and Socket.IO", { timeout: 180000 }, async (t) => {
    const dbPort = process.env.CHATNOVA_TEST_MONGO_PORT || "27017";
    assert.match(dbPort, /^\d{1,5}$/);
    assert.ok(Number(dbPort) >= 1 && Number(dbPort) <= 65535, "Test MongoDB port must be 1–65535");
    const name = "chatnova_test_" + randomUUID().replaceAll("-", "");
    const uri = `mongodb://127.0.0.1:${dbPort}/${name}`;
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
    try {
        await client.connect();
    } catch (cause) {
        await client.close();
        throw new Error("Start a disposable MongoDB on 127.0.0.1:" + dbPort + " or set CHATNOVA_TEST_MONGO_PORT.", { cause });
    }
    const db = client.db(name);
    const sockets = [];
    let workdir, server, exited;
    t.after(async () => {
        try {
            for (const socket of sockets) socket.disconnect();
            if (server) {
                server.kill();
                await exited;
            }
        } finally {
            try { await db.dropDatabase(); } finally {
                await client.close();
                if (workdir) await rm(workdir, { recursive: true, force: true });
            }
        }
    });
    workdir = await mkdtemp(path.join(tmpdir(), "chatnova-checks-"));
    const sessions = db.collection("devicesessions");
    const userAgent = "Mozilla/5.0 (Linux; Android 15)";
    const origin = "http://localhost:5173";
    const inbox = await require("./signupInbox.cjs")();
    t.after(() => inbox.close());
    const port = await unusedPort();
    const baseURL = `http://127.0.0.1:${port}`;
    const secret = randomBytes(32).toString("hex");
    const reviewers = Array.from({ length: 3 }, () => ({
        id: new ObjectId(), seed: new (require("otpauth").Secret)({ size: 20 }).base32
    }));
    const reviewerKeys = JSON.stringify(Object.fromEntries(reviewers.map(r => [String(r.id), r.seed])));
    function startNode(port) {
        // An empty cwd prevents dotenv from loading a developer's deployment credentials.
        const env = { PORT: String(port), NODE_ENV: "test", MONGO_URI: uri, JWT_SECRET: secret,
            FRONTEND_URL: origin, MAIL_PROVIDER: "mailpit", MAILPIT_HOST: "127.0.0.1",
            MAILPIT_PORT: String(inbox.port), REVIEWER_TOTP_KEYS: reviewerKeys };
        for (const key of ["SystemRoot", "WINDIR", "PATH", "TEMP", "TMP", "TMPDIR"]) {
            if (process.env[key]) env[key] = process.env[key];
        }
        return spawn(process.execPath, [path.resolve(__dirname, "../server.js")], {
            cwd: workdir, env, stdio: ["ignore", "ignore", "inherit"]
        });
    }
    server = startNode(port);
    exited = once(server, "exit");

    async function request(route, method, body, token) {
        const headers = { Origin: origin, "User-Agent": userAgent };
        if (token) headers.Authorization = "Bearer " + token;
        if (body) headers["Content-Type"] = "application/json";
        return fetch(baseURL + route, { method, headers, body: body && JSON.stringify(body) });
    }
    function connect(token, transport = "websocket", url = baseURL) {
        const socket = io(url, {
            autoConnect: false, forceNew: true, reconnection: false, timeout: 3000,
            transports: [transport], auth: { token }, extraHeaders: { Origin: origin }
        });
        sockets.push(socket);
        return new Promise((resolve) => {
            socket.once("connect", () => resolve(socket));
            socket.once("connect_error", () => resolve(null));
            socket.connect();
        });
    }

    let ready = false;
    for (let i = 0; i < 80 && server.exitCode === null; i++) {
        try { ready = (await request("/health/ready", "GET")).ok; } catch {}
        if (ready) break;
        await delay(100);
    }
    assert.ok(ready, "test service must become ready");
    const user = { username: "SessionTest", email: "session@example.test", password: randomBytes(20).toString("hex") };
    async function register(account) {
        assert.equal((await request("/api/auth/signup/start", "POST", { email: account.email })).status, 202);
        const url = await inbox.wait(account.email);
        const token = new URLSearchParams(url.hash.slice(1)).get("token");
        assert.equal((await request("/api/auth/signup/confirm", "POST", { ...account, token })).status, 201);
    }
    await t.test("mailbox verification, resend, expiry and one-time confirmation", async () =>
        require("./signupChecks.cjs")({ request, inbox, db, origin }));
    await t.test("verified recovery revokes old sessions on two API nodes", async () => {
        const otherPort = await unusedPort();
        const url = "http://127.0.0.1:" + otherPort;
        const other = startNode(otherPort);
        const closed = once(other, "exit");
        try {
            for (let i = 0; i < 90; i++) {
                try { if ((await fetch(url + "/health/ready")).ok) break; } catch {}
                await delay(100);
            }
            await require("./recoveryChecks.cjs")({ request, inbox, db, origin, baseURL, connect, secret,
                remoteConnect: token => connect(token, "websocket", url) });
        } finally { other.kill(); await closed; }
    });
    await t.test("private follows, approval ownership, block precedence, paging, request budget and cleanup", () =>
        require("./follows.cjs")({ db, request }));
    await t.test("reporter receipt history, isolation, active leases, outcomes and retention", () =>
        require("./reportReceipts.cjs")({ db, request }));
    await t.test("staff authenticator, atomic claims, evidence gates and decisions", () =>
        require("./messageReview.cjs")({ baseURL, origin, db, reviewers, request }));
    await t.test("private groups, invitation consent, capacity and membership revocation", () =>
        require("./privateGroups.cjs")({ request, db }));
    await t.test("group text audience, paging, retries, expiry, blocks and deletion", () =>
        require("./groupTexts.cjs")({ request, db }));
    await t.test("private group report receipts, visibility, mixed quota and evidence cleanup", () =>
        require("./groupMessageReports.cjs")({ request, db }));
    await t.test("private photo and voice delivery, replay, validation, expiry and block", () =>
        require("./chatPhotos.cjs")({ db, request, baseURL, origin }));
    await t.test("first answering socket wins, stale signals and other devices are isolated", () =>
        require("./callSessions.cjs")({ db, request, connect }));
    await t.test("private message report evidence, membership, quota and deletion", () =>
        require("./messageReports.cjs")({ db, request }));
    await t.test("blocks, reports, privacy and reciprocal unblocks", () =>
        require("./safety.cjs")({ db, request, connect }));
    await t.test("send retries converge across sessions and fan out once", () =>
        require("./retrySends.cjs")({ db, request, connect }));
    await register(user);
    const login = async () => {
        const res = await request("/api/auth/login", "POST", user);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("cache-control"), "no-store");
        return res.json();
    };
    const [first, second] = await Promise.all([login(), login()]);
    const firstId = new ObjectId(jwt.decode(first.token).sid);
    const secondId = new ObjectId(jwt.decode(second.token).sid);
    const userId = first.user.id;
    await t.test("inbox previews, unread counts and history respect expiry and membership", () =>
        require("./inboxChecks.cjs")({ db, request, token: first.token, userId }));
    await t.test("cursor history is stable across page boundaries and new messages", () =>
        require("./historyPages.cjs")({ db, request, token: first.token, userId }));
    assert.notEqual(String(firstId), String(secondId));
    assert.equal(await sessions.countDocuments({ userId: new ObjectId(userId) }), 2);
    const record = await sessions.findOne({ _id: firstId });
    assert.equal(record.platform, "Android");
    assert.equal(+record.expiresAt, jwt.decode(first.token).exp * 1000);
    assert.equal(record.revokedAt, null);
    assert.equal((await request("/api/auth/login", "POST", { ...user, password: "incorrect" })).status, 401);
    assert.equal(await sessions.countDocuments(), 2);

    const profile = (token) => request("/api/users/profile", "GET", undefined, token);
    assert.equal((await profile(first.token)).status, 200);
    const oldToken = jwt.sign({ userId }, secret, { expiresIn: "7d" });
    assert.equal((await profile(oldToken)).status, 200);
    assert.ok(await connect(oldToken, "polling"));
    assert.equal(await sessions.countDocuments(), 2);

    // Fixture state transitions exercise the access gates independently of a future devices UI.
    await sessions.updateOne({ _id: firstId }, { $set: { revokedAt: new Date() } });
    assert.equal((await profile(first.token)).status, 401);
    assert.equal(await connect(first.token), null);
    assert.equal((await profile(second.token)).status, 200);

    await sessions.updateOne({ _id: secondId }, { $set: { expiresAt: new Date(Date.now() + 2000) } });
    const live = await connect(second.token);
    assert.ok(live);
    const [reason] = await once(live, "disconnect", { signal: AbortSignal.timeout(7000) });
    assert.equal(reason, "io server disconnect");
    assert.equal((await profile(second.token)).status, 401);
    assert.equal(await connect(second.token), null);

    await t.test("browser login, rotation, concurrent retry, family reuse and logout", async () => {
        const web = (route, body, cookie, extra = {}) => fetch(baseURL + "/api/auth/web/" + route, {
            method: "POST", headers: { Origin: origin, "X-ChatNOVA-Web": "1", "Content-Type": "application/json",
                ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: JSON.stringify(body || {})
        });
        function cookiePair(response) {
            const raw = response.headers.get("set-cookie");
            assert.ok(raw);
            return raw.split(";")[0];
        }
        assert.equal((await web("login", user, null, { "X-ChatNOVA-Web": "" })).status, 403);
        assert.equal((await web("login", user, null, { Origin: "https://other.example" })).status, 403);
        assert.equal((await web("refresh", {}, null, { Origin: "" })).status, 403);
        assert.equal((await web("refresh")).status, 401);
        const res = await web("login", { ...user, rememberMe: true });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("access-control-allow-credentials"), "true");
        assert.match(res.headers.get("set-cookie"), /HttpOnly/);
        assert.match(res.headers.get("set-cookie"), /SameSite=Strict/);
        assert.match(res.headers.get("set-cookie"), /Path=\/api\/auth\/web/);
        assert.match(res.headers.get("set-cookie"), /Expires=/);
        const initial = cookiePair(res);
        const result = await res.json();
        const claims = jwt.decode(result.token);
        assert.equal(claims.exp - claims.iat, 900);
        assert.equal(result.refresh, undefined);
        assert.equal((await profile(result.token)).status, 200);
        const other = await web("login", user);
        assert.doesNotMatch(other.headers.get("set-cookie"), /Expires=/);
        const otherData = await other.json();
        const responses = await Promise.all([web("refresh", {}, initial), web("refresh", {}, initial)]);
        assert.ok(responses.every(response => response.status === 200));
        const rotated = cookiePair(responses[0]);
        assert.ok(rotated !== initial && rotated === cookiePair(responses[1]));
        const record = await sessions.findOne({ _id: new ObjectId(claims.sid) });
        assert.equal(record.refreshVersion, 1);
        assert.equal(record.refreshDigest.length, 64);
        assert.ok(!JSON.stringify(record).includes(rotated.split("=")[1]));
        await sessions.updateOne({ _id: record._id }, { $set: { rotatedAt: new Date(Date.now() - 11000) } });
        assert.equal((await web("refresh", {}, initial)).status, 401);
        assert.equal((await web("refresh", {}, rotated)).status, 401);
        assert.equal((await profile(result.token)).status, 401);
        assert.equal((await profile(otherData.token)).status, 200);
        const logout = await web("logout", {}, cookiePair(other));
        assert.equal(logout.status, 204);
        assert.match(logout.headers.get("set-cookie"), /1970/);
        assert.equal((await web("refresh", {}, cookiePair(other))).status, 401);
        assert.equal((await profile(otherData.token)).status, 401);
    });

    await t.test("owner-scoped device list, cursor pages and selected live-session sign-out", () =>
        require("./manageDevices.cjs")({ request, connect, login, register, user, oldToken, baseURL, origin, sessions }));

    const third = await login();
    assert.equal((await request("/api/users/me", "DELETE", { password: user.password }, third.token)).status, 200);
    assert.equal(await sessions.countDocuments(), 0);
    assert.equal((await profile(oldToken)).status, 401);
    assert.equal((await profile(third.token)).status, 401);
    assert.equal(await connect(oldToken), null);
    assert.equal(await connect(third.token), null);
    const featureChecks = [
        "socialProfiles", "profilePosts", "followingFeed", "postLikes", "savedPosts",
        "postComments", "commentMentions", "photoPostReports", "activity", "stories"
    ];
    for (const name of featureChecks) {
        await t.test(name, () => require("./" + name + ".cjs")({ db, request, baseURL }));
    }
    await t.test("notification sounds through Socket.IO", () =>
        require("./notificationSounds.cjs")(db, baseURL, origin));
    await t.test("every integration module has been included", async () => {
        const files = (await readdir(__dirname)).filter(file => file.endsWith(".cjs"));
        const missing = files.filter(file => !require.cache[path.join(__dirname, file)]);
        assert.deepEqual(missing, [], "Register new check modules in the test harness");
    });
    await t.test("verification IP budget is shared across requests", async () => {
        let response;
        for (let i = 0; i < 81; i++) {
            response = await request("/api/auth/signup/start", "POST", { email: "quota@example.test" });
            if (response.status === 429) break;
            assert.equal(response.status, 202);
        }
        assert.equal(response.status, 429);
    });
});

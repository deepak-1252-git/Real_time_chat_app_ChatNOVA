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

// Cold starts can include all Mongo indexes and the first load of native media
// modules. Check both workers explicitly instead of racing the second login.
async function waitForReady(child, url) {
    const deadline = Date.now() + 60000;
    let status = "no response";
    while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
        try {
            const response = await fetch(url + "/health/ready", { signal: AbortSignal.timeout(3000) });
            status = response.status;
            await response.body?.cancel();
            if (response.ok) return;
        } catch (error) { status = error.cause?.code || error.name; }
        await delay(150);
    }
    assert.fail("Local API did not become ready at " + url + " (" + (child.signalCode ?? child.exitCode ?? status) + ")");
}

// This limit covers the whole serial suite, including two API bootstraps.
// Individual expiry, single-use and socket deadlines are tested independently.
test("ChatNOVA integration checks through HTTP and Socket.IO", { timeout: 1200000 }, async (t) => {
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
    const { privateKey, publicKey } = require("node:crypto").generateKeyPairSync("rsa", { modulusLength: 2048 });
    const clientId = "chatnova-qa.apps.googleusercontent.com";
    function startNode(port, trustedProxy = "") {
        // An empty cwd prevents dotenv from loading a developer's deployment credentials.
        const env = { PORT: String(port), NODE_ENV: "test", MEDIA_STORAGE: "mongo", MONGO_URI: uri, JWT_SECRET: secret,
            FCM_PROJECT_ID: "chatnova-qa", GOOGLE_CLIENT_ID: clientId, CHATNOVA_TEST_GOOGLE_PEM: publicKey.export({ type: "spki", format: "pem" }),
            FRONTEND_URL: origin, MAIL_PROVIDER: "mailpit", MAILPIT_HOST: "127.0.0.1",
            MAILPIT_PORT: String(inbox.port), REVIEWER_TOTP_KEYS: reviewerKeys, TRUSTED_PROXY_IPS: trustedProxy };
        for (const key of ["SystemRoot", "WINDIR", "PATH", "TEMP", "TMP", "TMPDIR"]) {
            if (process.env[key]) env[key] = process.env[key];
        }
        return spawn(process.execPath, ["--require", path.join(__dirname, "fixtures/googleCert.cjs"), path.resolve(__dirname, "../server.js")], {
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

    await waitForReady(server, baseURL);
    const user = { username: "SessionTest", email: "session@example.test", password: randomBytes(20).toString("hex") };
    async function register(account) {
        assert.equal((await request("/api/auth/signup/start", "POST", { email: account.email })).status, 202);
        const code = await inbox.wait(account.email);
        const verification = await request("/api/auth/signup/verify", "POST", { email: account.email, code });
        assert.equal(verification.status, 200);
        const { token } = await verification.json();
        assert.equal((await request("/api/auth/signup/confirm", "POST", { ...account, token })).status, 201);
    }
    await t.test("mailbox verification, resend, expiry and one-time confirmation", async () =>
        require("./signupChecks.cjs")({ request, inbox, db }));
    await t.test("recovery and password login across two API nodes", async (nodes) => {
        const otherPort = await unusedPort();
        const url = "http://127.0.0.1:" + otherPort;
        const other = startNode(otherPort, "127.0.0.1");
        const closed = once(other, "exit");
        try {
            await waitForReady(other, url);
            await nodes.test("password quota is shared by web and legacy login across workers", async () => {
                const body = { email: "login-budget@example.test", password: "unused-test-value" };
                // Both requests represent the same loopback peer. Only the second worker trusts its proxy.
                for (let attempt = 0; attempt < 20; attempt++) {
                    assert.equal((await request("/api/auth/login", "POST", body)).status, 401);
                }
                const proxyLogin = (clientIP) => fetch(url + "/api/auth/web/login", {
                    method: "POST", headers: { Origin: origin, "X-ChatNOVA-Web": "1",
                        "Content-Type": "application/json", "X-Forwarded-For": clientIP },
                    body: JSON.stringify({ ...body, email: body.email.toUpperCase() })
                });
                const limited = await proxyLogin("127.0.0.1");
                assert.equal(limited.status, 429);
                assert.ok(Number(limited.headers.get("retry-after")) > 0);
                assert.equal((await proxyLogin("192.0.2.9")).status, 401);
            });
            await nodes.test("verified recovery revokes old sessions", () =>
                require("./recoveryChecks.cjs")({ request, inbox, db, origin, baseURL, connect, secret,
                    remoteConnect: token => connect(token, "websocket", url) }));
        } finally { other.kill(); await closed; }
    });
    await t.test("retired follows, stranger chat denial, discovery and two-way blocks", () =>
        require("./follows.cjs")({ db, request, connect }));
    await t.test("reporter receipt history, isolation, active leases, outcomes and retention", () =>
        require("./reportReceipts.cjs")({ db, request }));
    await t.test("staff authenticator, atomic claims, evidence gates and decisions", () =>
        require("./messageReview.cjs")({ baseURL, origin, db, reviewers, request }));
    await t.test("private groups, invitation consent, capacity and membership revocation", () =>
        require("./privateGroups.cjs")({ request, db }));
    await t.test("Phase 3 chat, groups and mentions", sub => require("./phase3.cjs")(sub, { request, db, connect }));
    await t.test("group inbox, live reads, audience, paging, retries, expiry, blocks and deletion", () =>
        require("./groupTexts.cjs")({ request, db, connect }));
    await t.test("membership-scoped media, mute, reactions, deletion, replay and expiry", () =>
        require("./conversationActions.cjs")({ db, request, connect, baseURL, origin }));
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

    const web = (route, body, cookie, extra = {}) => fetch(baseURL + "/api/auth/web/" + route, {
        method: "POST", headers: { Origin: origin, "X-ChatNOVA-Web": "1", "Content-Type": "application/json",
            ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: JSON.stringify(body || {})
    });
    function cookiePair(response) {
        const raw = response.headers.get("set-cookie");
        assert.ok(raw);
        return raw.split(";")[0];
    }

    await t.test("browser login, rotation, concurrent retry, family reuse and logout", async () => {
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
        const day = 86400000;
        async function assertLifetime(token, days, persistent) {
            const { sid } = jwt.decode(token);
            const row = await sessions.findOne({ _id: new ObjectId(sid) });
            assert.equal(row.persistent, persistent);
            assert.ok(Math.abs((row.expiresAt - row.createdAt) - days * day) < 5000);
            return row.expiresAt.toUTCString();
        }
        const rememberedExpiry = await assertLifetime(result.token, 30, true);
        assert.ok(res.headers.get("set-cookie").includes("Expires=" + rememberedExpiry));
        await assertLifetime(otherData.token, 7, false);
        assert.doesNotMatch(other.headers.get("set-cookie"), /Max-Age=/i);
        const responses = await Promise.all([web("refresh", {}, initial), web("refresh", {}, initial)]);
        assert.ok(responses.every(response => response.status === 200));
        assert.ok(responses.every(r => r.headers.get("set-cookie").includes("Expires=" + rememberedExpiry)));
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

    await t.test("refresh preserves a pre-upgrade expiry and rejects an expired session", async () => {
        const login = await web("login", { ...user, rememberMe: true });
        const { token } = await login.json();
        const id = new ObjectId(jwt.decode(token).sid);
        const priorDeadline = new Date(Date.now() + 60000);
        await sessions.updateOne({ _id: id }, { $set: { expiresAt: priorDeadline } });
        const refresh = await web("refresh", {}, cookiePair(login));
        assert.equal(refresh.status, 200);
        assert.ok(refresh.headers.get("set-cookie").includes("Expires=" + priorDeadline.toUTCString()));
        const rotated = jwt.decode((await refresh.json()).token);
        assert.equal(rotated.exp, Math.floor(+priorDeadline / 1000));
        await sessions.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        assert.equal((await web("refresh", {}, cookiePair(refresh))).status, 401);
    });
    await t.test("Android sessions, push ownership, Google nonce and logout", () =>
        require("./androidSessions.cjs")({ baseURL, db, request, web, user, connect, clientId, privateKey }));
    const third = await login();
    assert.equal((await request("/api/users/me", "DELETE", { password: user.password }, third.token)).status, 200);
    assert.equal(await sessions.countDocuments(), 0);
    assert.equal((await profile(oldToken)).status, 401);
    assert.equal((await profile(third.token)).status, 401);
    assert.equal(await connect(oldToken), null);
    assert.equal(await connect(third.token), null);
    const featureChecks = [
        "peopleProfile", "socialProfiles", "profilePosts", "followingFeed", "postLikes", "savedPosts",
        "postShares", "postComments", "commentMentions", "photoPostReports", "activity", "stories"
    ];
    for (const name of featureChecks) {
        await t.test(name, () => require("./" + name + ".cjs")({ db, request, baseURL }));
    }
    await t.test("notification sounds through Socket.IO", () =>
        require("./notificationSounds.cjs")(db, baseURL, origin));
    await t.test("Google web accounts", parent =>
        require("./googleAccounts.cjs")({ parent, db, web, request, inbox, cookiePair, clientId, privateKey }));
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

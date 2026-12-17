const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { MongoClient } = require("mongodb");
const bcrypt = require("bcryptjs");
const { io } = createRequire(resolve(__dirname, "../../client/package.json"))("socket.io-client");

async function checkSounds(db, base, origin) {
    const users = db.collection("users"), mutes = db.collection("notificationmutes");
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = ["Sender", "Recipient", "Third"].map(label => ({
        username: label + password.slice(0, 6), email: label + password + "@example.test", password: hash
    }));
    const { insertedIds } = await users.insertMany(accounts);
    const ids = Object.values(insertedIds).map(String), tokens = [], sockets = [];
    const all = { $in: Object.values(insertedIds) };
    function api(who, path, method = "GET", body) {
        return fetch(base + path, { method, headers: { "Content-Type": "application/json",
            ...(tokens[who] && { Authorization: "Bearer " + tokens[who] }) }, body: body && JSON.stringify(body) });
    }
    const mute = (who, peer, method) => api(who, "/api/v1/notification-mutes/" + ids[peer], method);
    const settings = body => api(1, "/api/users/me/settings", "PUT", body);
    const request = actor => api(actor, "/api/connections/request/" + ids[1], "POST");
    try {
        for (const account of accounts) {
            const login = await api(-1, "/api/auth/login", "POST", { email: account.email, password });
            assert.equal(login.status, 200);
            tokens.push((await login.json()).token);
        }
        for (const token of tokens) {
            const socket = io(base, { auth: { token }, extraHeaders: { Origin: origin }, transports: ["websocket"],
                reconnection: false, autoConnect: false });
            sockets.push(socket);
            const connected = once(socket, "connect", { signal: AbortSignal.timeout(4000) });
            socket.connect(); await connected;
        }
        const events = [], messages = [];
        sockets[1].on("notificationTone", data => events.push(data));
        sockets[1].on("receiveMessage", data => messages.push(data));
        async function tone(kind, actor, sound = "default") {
            for (let i = 0; i < 80 && !events.length; i++) await delay(25);
            assert.deepEqual(events.splice(0), [{ kind, actor: ids[actor], tone: sound }]);
        }
        async function silent() { await delay(180); assert.deepEqual(events.splice(0), []); }
        async function send(key = Date.now() + "." + randomUUID()) {
            const result = await sockets[0].timeout(4000).emitWithAck("sendMessageWithAck", {
                ownerId: ids[0], receiverId: ids[1], message: "Test message", clientMessageId: key
            });
            return result;
        }
        assert.equal((await mute(-1, 0)).status, 401);
        assert.equal((await mute(1, 1)).status, 400);
        const initial = await mute(1, 0);
        assert.match(initial.headers.get("cache-control"), /no-store/);
        assert.deepEqual(await initial.json(), { muted: false });
        const pending = await request(0);
        assert.equal(pending.status, 201);
        const { connection } = await pending.json();
        await tone("request", 0);
        assert.equal((await api(1, "/api/connections/" + connection.id + "/accept", "PUT")).status, 200);
        const retryKey = Date.now() + "." + randomUUID();
        assert.ok((await send(retryKey)).ok);
        await tone("message", 0);
        assert.ok((await send(retryKey)).ok); await silent();
        const received = messages.length;
        assert.equal((await settings({ messageSounds: false })).status, 200);
        assert.ok((await send()).ok); await silent();
        assert.equal(messages.length, received + 1);
        assert.equal((await settings({ messageSounds: true, requestSounds: false, notificationSoundType: "softPop" })).status, 200);
        assert.equal((await request(2)).status, 201); await silent();
        assert.ok((await send()).ok); await tone("message", 0, "softPop");
        const mutesSaved = await Promise.all([mute(1, 0, "PUT"), mute(1, 0, "PUT")]);
        for (const r of mutesSaved) assert.deepEqual(await r.json(), { muted: true });
        assert.equal(await mutes.countDocuments({ recipient: insertedIds[1], actor: insertedIds[0] }), 1);
        assert.deepEqual(await (await mute(0, 1)).json(), { muted: false });
        assert.ok((await send()).ok); await silent();
        assert.deepEqual(await (await mute(1, 0, "DELETE")).json(), { muted: false });
        assert.ok((await send()).ok); await tone("message", 0, "softPop");
        const clock = offset => new Date(Date.now() + offset * 60000).toISOString().slice(11, 16);
        const quietHours = { enabled: true, start: clock(-10), end: clock(10), timeZone: "UTC" };
        const save = await settings({ quietHours });
        assert.deepEqual((await save.json()).preferences.quietHours, quietHours);
        assert.equal((await settings({ quietHours: { ...quietHours, timeZone: "Unknown/Zone" } })).status, 400);
        assert.equal((await settings({ requestSounds: "yes" })).status, 400);
        assert.deepEqual((await (await api(1, "/api/users/me")).json()).user.preferences.quietHours, quietHours);
        assert.ok((await send()).ok); await silent();
        assert.equal((await settings({ quietHours: { ...quietHours, enabled: false }, notificationSound: false })).status, 200);
        assert.ok((await send()).ok); await silent();
        assert.equal((await settings({ notificationSound: true })).status, 200);
        assert.ok((await send()).ok); await tone("message", 0, "softPop");
        assert.equal((await api(1, "/api/safety/blocks/" + ids[0], "PUT")).status, 204);
        assert.equal((await send()).ok, false); await silent();
        assert.equal((await mute(1, 0, "PUT")).status, 404);
        await mute(1, 2, "PUT");
        assert.equal((await api(2, "/api/users/me", "DELETE", { password })).status, 200);
        assert.equal(await mutes.countDocuments({ actor: insertedIds[2] }), 0);
    } finally {
        for (const socket of sockets) socket.disconnect();
        await mutes.deleteMany({ recipient: all });
        await db.collection("messages").deleteMany({ sender: all });
        await db.collection("connections").deleteMany({ requester: all });
        await db.collection("devicesessions").deleteMany({ userId: all });
        await users.deleteMany({ _id: all });
    }
}

module.exports = checkSounds;

if (require.main === module) (async () => {
    const { TEST_MONGO_URI, TEST_API_URL, TEST_ORIGIN } = process.env;
    if (!TEST_MONGO_URI || !TEST_API_URL || !TEST_ORIGIN) throw new Error("Set the disposable database, API URL and web origin.");
    const client = await MongoClient.connect(TEST_MONGO_URI);
    try { await checkSounds(client.db(), TEST_API_URL, TEST_ORIGIN); console.log("Notification sound checks passed."); }
    finally { await client.close(); }
})().catch(err => { console.error(err.stack); process.exitCode = 1; });

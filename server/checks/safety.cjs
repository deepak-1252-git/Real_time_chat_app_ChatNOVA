const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const bcrypt = require("bcryptjs");

module.exports = async function checkSafety({ db, request, connect }) {
    const users = db.collection("users");
    const password = randomBytes(16).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const docs = Array.from({length: 8}, (_, i) => ({
        username: "Safety" + i, email: "safety" + i + "@example.test", password: hash
    }));
    const { insertedIds } = await users.insertMany(docs);
    const ids = Object.values(insertedIds).map(String);
    const tokens = await Promise.all(docs.slice(0, 3).map(async u => {
        const res = await request("/api/auth/login", "POST", { email: u.email, password });
        return (await res.json()).token;
    }));
    const api = (who, route, method = "GET", body) => request(route, method, body, tokens[who]);
    const block = (owner, peer, method = "PUT") => api(owner, "/api/safety/blocks/" + ids[peer], method);
    const report = (owner, peer, details = "private note") => api(owner, "/api/safety/reports/" + ids[peer],
        "POST", { reason: "harassment", details });
    const listed = async owner => (await (await api(owner, "/api/safety/blocks")).json()).users.map(u => u.userId);
    const target = "/api/connections/request/" + ids[1];
    const ask = await api(0, target, "POST");
    const link = (await ask.json()).connection.id;
    assert.equal((await api(1, "/api/connections/" + link + "/accept", "PUT")).status, 200);
    const a = await connect(tokens[0]), b = await connect(tokens[1]);
    try {
        assert.equal((await request("/api/safety/blocks", "GET")).status, 401);
        assert.equal((await block(0, 0)).status, 400);
        assert.equal((await report(0, 1, "x".repeat(501))).status, 400);
        const reports = await Promise.all([report(0, 1), report(0, 1)]);
        assert.deepEqual(reports.map(r => r.status).sort(), [200, 201]);
        const receipts = await Promise.all(reports.map(r => r.json()));
        assert.equal(receipts[0].receipt, receipts[1].receipt);
        assert.equal((await api(1, "/api/safety/reports/" + ids[0])).status, 404);
        assert.equal(await db.collection("userreports").countDocuments({details: "private note", target: insertedIds[1]}), 1);
        const removed = once(b, "connectionRemoved", {signal: AbortSignal.timeout(3000)});
        assert.equal((await block(0, 1)).status, 204);
        const [event] = await removed;
        assert.deepEqual(event, {connectionId: link, reason: "removed", userId: ids[0]});
        assert.deepEqual(await listed(0), [ids[1]]);
        assert.deepEqual(await listed(1), []);
        assert.deepEqual(await listed(2), []);
        const queued = await db.collection("messages").insertOne({
            sender: insertedIds[0], receiver: insertedIds[1], message: "queued before block",
            isDelivered: false, createdAt: new Date()
        });
        const reconnected = await connect(tokens[1]);
        // Registration marks eligible queued messages before broadcasting its online list.
        await once(reconnected, "onlineUsers", {signal: AbortSignal.timeout(3000)});
        assert.equal((await db.collection("messages").findOne({_id: queued.insertedId})).isDelivered, false);
        reconnected.disconnect();
        assert.equal((await api(1, "/api/connections/" + link, "DELETE")).status, 404);
        for (const [owner, peer] of [[0, 1], [1, 0]]) {
            assert.equal((await api(owner, "/api/connections/request/" + ids[peer], "POST")).status, 404);
            assert.equal((await api(owner, "/api/messages/" + ids[peer])).status, 403);
            for (const route of ["/api/users", "/api/users/discover?q=Safety", "/api/users/search?q=Safety"]) {
                const data = await (await api(owner, route)).json();
                assert.ok(!data.users.some(u => u.userId === ids[peer]));
                assert.ok(data.users.some(u => u.userId === ids[2]));
            }
        }
        const result = await b.timeout(3000).emitWithAck("sendMessageWithAck", {
            ownerId: ids[1], receiverId: ids[0], message: "blocked", clientMessageId: Date.now() + "." + randomUUID()
        });
        assert.equal(result.code, "forbidden");
        for (const [eventName, payload] of [["callUser", {receiverId: ids[0]}], ["typing", {recipientId: ids[0]}]]) {
            const rejected = once(b, "actionRejected", {signal: AbortSignal.timeout(3000)});
            b.emit(eventName, payload);
            await rejected;
        }
        assert.equal((await block(1, 0, "DELETE")).status, 204);
        assert.equal((await api(1, "/api/messages/" + ids[0])).status, 403);
        assert.equal((await block(1, 0)).status, 204);
        assert.equal((await block(0, 1, "DELETE")).status, 204);
        assert.deepEqual(await listed(1), [ids[0]]);
        assert.equal((await api(0, target, "POST")).status, 404);
        await block(1, 0, "DELETE");
        assert.equal((await api(0, "/api/messages/" + ids[1])).status, 403);
        assert.equal((await api(0, target, "POST")).status, 201);
        // A pending request also disappears when blocked; stale accept cannot bring it back.
        const pending = (await (await api(1, "/api/connections/requests")).json()).incoming[0];
        await Promise.all([block(0, 1), block(1, 0)]);
        assert.equal((await api(1, "/api/connections/" + pending.connectionId + "/accept", "PUT")).status, 404);
        await Promise.all([block(0, 1, "DELETE"), block(1, 0, "DELETE")]);
        assert.deepEqual(await listed(0), []);
        assert.deepEqual(await listed(1), []);
        const quota = await Promise.all([2,3,4,5,6,7].map(i => report(0, i)));
        assert.equal(quota.filter(r => r.status === 201).length, 4);
        assert.equal(quota.filter(r => r.status === 429).length, 2);
    } finally {
        a.disconnect(); b.disconnect();
        const group = { $in: Object.values(insertedIds) };
        await db.collection("devicesessions").deleteMany({ userId: group });
        await db.collection("connections").deleteMany({ requester: group });
        await db.collection("messages").deleteMany({ sender: group });
        await db.collection("userreports").deleteMany({ reporter: group });
        await users.deleteMany({ _id: group });
    }
};

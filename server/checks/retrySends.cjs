const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const bcrypt = require("bcryptjs");

module.exports = async function checkRetrySends({ db, request, connect }) {
    const users = db.collection("users"), messages = db.collection("messages"), connections = db.collection("connections");
    const password = randomBytes(16).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const docs = ["SendOne", "SendTwo", "SendThree"].map(name => ({
        username: name, email: name + "@example.test", password: hash, emailVerifiedAt: new Date()
    }));
    const { insertedIds: ids } = await users.insertMany(docs);
    const link = (a, b) => ({ requester: ids[a], recipient: ids[b], status: "accepted", pairKey: [String(ids[a]), String(ids[b])].sort().join("_") });
    await connections.insertMany([link(0, 1), link(0, 2)]);
    const open = async n => {
        const res = await request("/api/auth/login", "POST", { email: docs[n].email, password });
        return connect((await res.json()).token);
    };
    const sockets = await Promise.all([open(0), open(0), open(1)]);
    const [first, second, peer] = sockets;
    const received = [];
    peer.on("receiveMessage", msg => received.push(msg));
    const send = (socket, packet) => socket.timeout(3000).emitWithAck("sendMessageWithAck", packet);
    const key = () => Date.now() + "." + randomUUID();
    const packet = { ownerId: String(ids[0]), receiverId: String(ids[1]), message: "hello", clientMessageId: key() };
    try {
        const [a, b] = await Promise.all([send(first, packet), send(second, packet)]);
        assert.ok(a.ok && b.ok);
        assert.equal(a.message._id, b.message._id);
        assert.equal((await send(second, packet)).message._id, a.message._id);
        assert.equal((await send(second, { ...packet, message: "changed" })).code, "conflict");
        assert.equal((await send(first, { ...packet, receiverId: String(ids[2]) })).code, "conflict");
        assert.equal((await send(first, { ...packet, clientMessageId: (Date.now() - 16 * 60000) + "." + randomUUID() })).code, "invalid");
        assert.equal((await send(peer, packet)).code, "forbidden");
        assert.ok((await send(peer, { ...packet, ownerId: String(ids[1]), receiverId: String(ids[0]) })).ok);
        await delay(80);
        assert.equal(received.length, 1);
        assert.equal(await messages.countDocuments({ sender: ids[0], clientMessageId: packet.clientMessageId }), 1);
        const legacyReceipt = once(first, "messageSent", { signal: AbortSignal.timeout(3000) });
        first.emit("sendMessage", { receiverId: String(ids[1]), message: "from old client" });
        const [legacy] = await legacyReceipt;
        assert.equal(legacy.message, "from old client");
        assert.equal(legacy.clientMessageId, undefined);
        await connections.deleteOne(link(0, 1));
        assert.equal((await send(second, packet)).code, "forbidden");
    } finally {
        for (const socket of sockets) socket.disconnect();
        const group = { $in: Object.values(ids) };
        await messages.deleteMany({ sender: group }); await connections.deleteMany({ requester: group });
        await db.collection("devicesessions").deleteMany({ userId: group }); await users.deleteMany({ _id: group });
    }
};

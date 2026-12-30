const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");

module.exports = async function checkHistoryPages({ db, request, token, userId }) {
    const self = new ObjectId(userId), peer = new ObjectId(), other = new ObjectId();
    const messages = db.collection("messages"), connections = db.collection("connections");
    const pair = id => ({ requester: self, recipient: id, status: "accepted", pairKey: [String(self), String(id)].sort().join("_") });
    await connections.insertMany([pair(peer), pair(other)]);
    const now = Date.now();
    // Consecutive boundaries fall inside the same millisecond in both directions.
    const records = Array.from({ length: 125 }, (_, index) => ({
        _id: new ObjectId(), sender: index % 2 ? peer : self, receiver: index % 2 ? self : peer,
        message: "page-" + index, createdAt: new Date(now - 30000)
    }));
    const path = "/api/messages/";
    const page = (cursor, id = peer) => request(path + id + (cursor === undefined ? "" : "?before=" + encodeURIComponent(cursor)), "GET", undefined, token);
    try {
        await messages.insertMany([...records, { sender: self, receiver: peer, message: "expired", createdAt: new Date(now - 259203000) }]);
        const head = await (await page()).json();
        assert.equal(head.messages.length, 50);
        assert.ok(head.nextCursor);
        await messages.deleteOne({ _id: records[75]._id }); // A cursor survives deletion of its boundary row.
        await messages.insertOne({ sender: peer, receiver: self, message: "arrived later", createdAt: new Date() });
        const middle = await (await page(head.nextCursor)).json();
        const end = await (await page(middle.nextCursor)).json();
        assert.deepEqual([middle.messages.length, end.messages.length, end.nextCursor], [50, 25, null]);
        assert.deepEqual([...end.messages, ...middle.messages, ...head.messages].map(m => m._id), records.map(r => String(r._id)));
        assert.equal((await page("broken")).status, 400);
        assert.equal((await page(head.nextCursor, other)).status, 400);
        const delta = (cursor, id = peer) =>
            request(path + id + "?since=" + encodeURIComponent(cursor), "GET", undefined, token);
        assert.equal((await delta(head.sync, other)).status, 400);
        assert.equal((await delta(head.nextCursor)).status, 400);
        assert.equal((await delta(head.sync + "x")).status, 400);
        assert.deepEqual((await (await delta(head.sync)).json()).messages, []);
        await messages.updateOne({ _id: records[120]._id }, { $set: { updatedAt: new Date(), isRead: true } });
        const changed = await (await delta(head.sync)).json();
        assert.equal(changed.delta, true);
        assert.deepEqual(changed.messages.map(row => row._id), [String(records[120]._id)]);
        assert.equal(changed.messages[0].isRead, true);
        await messages.updateMany({ sender: self, receiver: peer }, { $set: { updatedAt: new Date() } });
        const reset = await (await delta(head.sync)).json();
        assert.equal(reset.delta, false);
        assert.equal(reset.messages.length, 50);
        assert.ok(reset.nextCursor);
        await connections.deleteOne(pair(peer));
        assert.equal((await delta(head.sync)).status, 403);
        assert.equal((await page(head.nextCursor)).status, 403);
    } finally {
        await messages.deleteMany({ $or: [{ sender: peer }, { receiver: peer }] });
        await connections.deleteMany({ requester: self, recipient: { $in: [peer, other] } });
    }
};

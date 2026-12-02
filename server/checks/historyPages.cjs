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
        await messages.insertMany([...records, { sender: self, receiver: peer, message: "expired", createdAt: new Date(now - 86403000) }]);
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
        await connections.deleteOne(pair(peer));
        assert.equal((await page(head.nextCursor)).status, 403);
    } finally {
        await messages.deleteMany({ $or: [{ sender: peer }, { receiver: peer }] });
        await connections.deleteMany({ requester: self, recipient: { $in: [peer, other] } });
    }
};

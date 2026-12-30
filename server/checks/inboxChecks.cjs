const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");

module.exports = async ({ db, request, token, userId }) => {
    const self = new ObjectId(userId);
    const peer = new ObjectId();
    const stranger = new ObjectId();
    const connections = db.collection("connections");
    const messages = db.collection("messages");
    const link = await connections.insertOne({ requester: peer, recipient: self, status: "accepted",
        pairKey: [String(peer), String(self)].sort().join("_") });
    const now = Date.now();
    const records = [
        [peer, self, "Old", now - 259205000],
        [peer, self, "Hello", now - 4000],
        [self, peer, "Reply", now - 3000],
        [stranger, self, "Unrelated", now - 1000]
    ].map(([sender, receiver, message, stamp]) => ({ sender, receiver, message, isRead: false, createdAt: new Date(stamp) }));
    const inserted = await messages.insertMany(records);
    try {
        const fetchSummary = async () => {
            const response = await request("/api/messages/unread", "GET", undefined, token);
            assert.equal(response.status, 200);
            assert.equal(response.headers.get("cache-control"), "no-store");
            return response.json();
        };
        const summary = await fetchSummary();
        assert.equal(summary.lastMessages[peer].message, "Reply");
        assert.deepEqual(summary.unreadCounts, { [peer]: 1 });
        assert.equal(summary.lastMessages[stranger], undefined);
        const history = await (await request("/api/messages/" + peer, "GET", undefined, token)).json();
        assert.deepEqual(history.messages.map(m => m.message), ["Hello", "Reply"]);
        assert.equal((await request("/api/messages/read-all", "PUT")).status, 401);
        for (let i = 0; i < 2; i++) {
            assert.equal((await request("/api/messages/read-all", "PUT", { userId: String(peer) }, token)).status, 204);
        }
        assert.deepEqual((await fetchSummary()).unreadCounts, {});
        const read = await messages.find({ _id: { $in: Object.values(inserted.insertedIds) }, isRead: true }).toArray();
        assert.deepEqual(read.map(m => m.message), ["Hello"]);
        assert.equal(read[0].isDelivered, true);
        const remove = ids => request("/api/messages/" + peer + "/actions/delete", "POST", { ids }, token);
        const [, incoming, outgoing] = Object.values(inserted.insertedIds).map(String);
        assert.equal((await remove([])).status, 400);
        assert.equal((await remove([incoming, outgoing])).status, 404);
        assert.equal((await fetchSummary()).lastMessages[peer].message, "Reply");
        assert.equal((await remove([outgoing])).status, 204);
        assert.equal((await remove([outgoing])).status, 204);
        assert.equal((await fetchSummary()).lastMessages[peer].message, "Hello");
        const synced = await (await request("/api/messages/" + peer + "?since=" +
            encodeURIComponent(history.sync), "GET", undefined, token)).json();
        assert.equal(synced.delta, false);
        assert.deepEqual(synced.messages.map(m => m.message), ["Hello"]);
        await connections.deleteOne({ _id: link.insertedId });
        assert.deepEqual((await fetchSummary()).lastMessages, {});
        assert.equal((await request("/api/messages/" + peer, "GET", undefined, token)).status, 403);
    } finally {
        await connections.deleteOne({ _id: link.insertedId });
        await messages.deleteMany({ _id: { $in: Object.values(inserted.insertedIds) } });
    }
};

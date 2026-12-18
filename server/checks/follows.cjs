const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");

module.exports = async function checkFollows({ db, request, connect }) {
    const users = db.collection("users"), follows = db.collection("follows"), links = db.collection("connections");
    const password = randomBytes(16).toString("hex"), hash = await bcrypt.hash(password, 10);
    const accounts = Array.from({ length: 2 }, (_, i) => ({ username: "FollowTest" + i,
        email: "follow" + i + "@example.test", password: hash }));
    const { insertedIds: ids } = await users.insertMany(accounts);
    const all = { $in: Object.values(ids) };
    const pair = (a,b) => [String(ids[a]), String(ids[b])].sort().join("_");
    try {
        const tokens = await Promise.all(accounts.map(async account => {
            const result = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(result.status, 200);
            return (await result.json()).token;
        }));
        async function find(actor, peer) {
            const r = await request("/api/users/discover?q=" + accounts[peer].username, "GET", null, tokens[actor]);
            assert.match(r.headers.get("cache-control"), /no-store/);
            return (await r.json()).users.find(user => user.userId === String(ids[peer]));
        }
        const row = { follower: ids[0], target: ids[1], pairKey: pair(0,1), status: "approved" };
        await follows.insertOne(row);
        for (const [path, method] of [["", "GET"], ["/to/" + ids[1], "PUT"], ["/" + row._id, "DELETE"]]) {
            assert.equal((await request("/api/follows" + path, method, null, tokens[0])).status, 404);
        }
        const discovery = await find(0,1);
        assert.equal(discovery.relation, "none");
        assert.equal(Object.hasOwn(discovery, "followStatus"), false);
        assert.equal(Object.hasOwn(discovery, "email"), false);
        const history = () => request("/api/messages/" + ids[1], "GET", null, tokens[0]);
        assert.equal((await history()).status, 403);
        const socket = await connect(tokens[0]);
        assert.ok(socket);
        try {
            const result = await socket.timeout(3000).emitWithAck("sendMessageWithAck", {
                ownerId: String(ids[0]), receiverId: String(ids[1]), message: "No connection",
                clientMessageId: Date.now() + "." + randomUUID()
            });
            assert.equal(result.ok, false);
            assert.equal(result.code, "forbidden");

            // A feed reader learns about opt-in publication, never the preceding private edit.
            const posts = db.collection("posts");
            const { insertedId: id } = await posts.insertOne({
                author: ids[1], audience: "followers", deleted: false, caption: "Restricted",
                requestId: randomUUID(), createdAt: new Date(), hour: 1, slot: 0
            });
            const path = "/api/v1/posts/" + id;
            const get = route => request(route, "GET", null, tokens[0]);
            const events = [];
            socket.on("contentChanged", hint => events.push(hint));
            assert.equal((await get("/api/v1/feed")).status, 200);
            for (const suffix of ["", "/photo", "/like", "/save", "/comments"]) {
                assert.equal((await get(path + suffix)).status, 404);
            }
            const comment = text => request(path + "/comments", "POST", { requestId: randomUUID(), text }, tokens[1]);
            assert.equal((await comment("Old discussion")).status, 201);
            const nextHint = () => require("node:events").once(socket, "contentChanged", { signal: AbortSignal.timeout(3000) });
            const published = nextHint();
            assert.equal((await request(path + "/audience", "PUT", { audience: "everyone", confirm: true }, tokens[1])).status, 204);
            assert.deepEqual(await published, [{ kind: "post", owner: String(ids[1]), id: String(id), deleted: false }]);
            assert.deepEqual((await (await get(path + "/comments")).json()).items, []);
            const updated = nextHint();
            assert.equal((await comment("New discussion")).status, 201);
            assert.equal((await updated)[0].kind, "comment");
            assert.deepEqual((await (await get(path + "/comments")).json()).items.map(item => item.text), ["New discussion"]);
            assert.equal(events.length, 2);
        } finally { socket.disconnect(); }
        assert.equal(await db.collection("messages").countDocuments({ sender: ids[0], receiver: ids[1] }), 0);
        assert.equal((await request("/api/connections/request/" + ids[1], "POST", null, tokens[0])).status, 201);
        assert.equal((await history()).status, 403);
        assert.equal((await request("/api/safety/blocks/" + ids[0], "PUT", null, tokens[1])).status, 204);
        assert.equal(await find(0,1), undefined);
        assert.equal(await find(1,0), undefined);
        assert.equal(await follows.countDocuments(row), 1);
        assert.equal((await request("/api/safety/blocks/" + ids[0], "DELETE", null, tokens[1])).status, 204);
        assert.equal((await find(0,1)).relation, "none");
        assert.equal((await history()).status, 403);
    } finally {
        await db.collection("posts").deleteMany({ author: all });
        await db.collection("postcomments").deleteMany({ postOwner: all });
        await follows.deleteMany({ follower: all });
        await links.deleteMany({ requester: all });
        await db.collection("devicesessions").deleteMany({ userId: all });
        await users.deleteMany({ _id: all });
    }
};

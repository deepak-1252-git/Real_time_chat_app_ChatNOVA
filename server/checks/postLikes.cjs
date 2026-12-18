const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkPostLikes({ db, request }) {
    const password = randomUUID();
    const hash = await bcrypt.hash(password, 10);
    const names = ["Owner", "Reader", "Second", "Pending", "Friend", "Reverse", "Other"];
    const accounts = names.map(name => ({
        _id: new ObjectId(), username: name + password.slice(0, 8), email: name + password + "@example.test", password: hash
    }));
    const ids = accounts.map(user => user._id);
    const [owner, reader, second, pending, friend, reverse] = ids;
    const users = db.collection("users"), posts = db.collection("posts"), likes = db.collection("postlikes");
    const follows = db.collection("follows"), connections = db.collection("connections");
    const pair = (a, b) => [String(a), String(b)].sort().join("_");
    const edge = (from, to, status = "approved") => ({ follower: from, target: to, pairKey: pair(from, to), status });
    const post = (author, audience, slot) => ({ _id: new ObjectId(), author, audience, deleted: false, createdAt: new Date(),
        requestId: randomUUID(), alt: "A photo", caption: "Garden", hour: 1, slot });
    const shared = post(owner, "everyone", 0), self = post(owner, "self", 1), another = post(second, "everyone", 0);
    await users.insertMany(accounts);
    try {
        const tokens = await Promise.all(accounts.map(async account => {
            const response = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(response.status, 200);
            return (await response.json()).token;
        }));
        const react = (method, who, id = shared._id) => request("/api/v1/posts/" + id + "/like", method, null, tokens[who]);
        async function state(method, who, count, liked, id) {
            const response = await react(method, who, id);
            assert.equal(response.status, 200);
            assert.match(response.headers.get("cache-control"), /no-store/);
            assert.deepEqual(await response.json(), { count, liked });
        }
        async function denied(who, id) {
            for (const method of ["GET", "PUT", "DELETE"]) {
                const response = await react(method, who, id);
                assert.equal(response.status, 404);
                assert.deepEqual(await response.json(), { message: "Post unavailable." });
            }
        }
        async function page(path, who) {
            const res = await request("/api/v1/" + path + "?include=likes", "GET", null, tokens[who]);
            assert.equal(res.status, 200);
            return (await res.json()).items;
        }
        await follows.insertMany([edge(reader, owner), edge(second, owner),
            edge(pending, owner, "pending"), edge(owner, reverse), edge(owner, second)]);
        await connections.insertOne({ requester: friend, recipient: owner, status: "accepted", pairKey: pair(friend, owner) });
        await posts.insertMany([shared, self, another]);

        for (const method of ["GET", "PUT", "DELETE"]) assert.equal((await react(method, -1)).status, 401);
        for (const who of [3, 4, 5, 6]) await state("GET", who, 0, false);
        await denied(1, "invalid"); await denied(1, new ObjectId()); await denied(1, self._id);
        await state("GET", 0, 0, false, self._id); await state("PUT", 0, 1, true, self._id);
        await Promise.all(Array.from({ length: 8 }, () => state("PUT", 1, 1, true)));
        await state("GET", 2, 1, false);
        await Promise.all(Array.from({ length: 4 }, () => state("DELETE", 1, 0, false)));
        const both = await Promise.all([react("PUT", 1), react("PUT", 2)]);
        assert.ok(both.every(response => response.status === 200));
        await state("GET", 2, 2, true); await state("GET", 0, 2, false);
        for (const path of ["feed", "posts/by/" + owner]) {
            const row = (await page(path, 1)).find(item => item._id === String(shared._id));
            assert.equal(row._id, String(shared._id));
            assert.deepEqual(row.reaction, { count: 2, liked: true });
        }
        const owned = await page("posts/by/me", 0);
        assert.deepEqual(owned.find(row => row._id === String(shared._id)).reaction, { count: 2, liked: false });
        assert.deepEqual(owned.find(row => row._id === String(self._id)).reaction, { count: 1, liked: true });

        assert.equal((await request("/api/safety/blocks/" + owner, "PUT", null, tokens[1])).status, 204);
        await denied(1, shared._id);
        assert.ok((await page("feed", 1)).every(item => item.author !== String(owner)));
        await state("GET", 0, 2, false);
        await connections.insertOne({ requester: second, recipient: owner, pairKey: pair(owner, second),
            status: "blocked", blockedBy: [owner] });
        await denied(2, shared._id);
        await connections.deleteOne({ pairKey: pair(owner, second) });

        await state("PUT", 0, 1, true, another._id);
        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[2])).status, 200);
        assert.equal(await likes.countDocuments({ $or: [{ actor: second }, { author: second }] }), 0);
        await denied(0, another._id);
        await state("GET", 0, 1, false);
        assert.equal((await request("/api/v1/posts/" + shared._id, "DELETE", null, tokens[0])).status, 204);
        assert.equal(await likes.countDocuments({ post: shared._id }), 0);
        await denied(0, shared._id);
        assert.equal(await likes.countDocuments({ post: self._id }), 1);
    } finally {
        await likes.deleteMany({ actor: { $in: ids } });
        await follows.deleteMany({ follower: { $in: ids } });
        await connections.deleteMany({ requester: { $in: ids } });
        await posts.deleteMany({ author: { $in: ids } });
        await db.collection("devicesessions").deleteMany({ userId: { $in: ids } });
        await users.deleteMany({ _id: { $in: ids } });
    }
}
module.exports = checkPostLikes;
if (require.main === module) {
    (async () => {
        const uri = process.env.TEST_MONGO_URI, base = process.env.TEST_API_URL;
        if (!uri || !base) throw new Error("Set TEST_API_URL and TEST_MONGO_URI to the same disposable test installation.");
        const client = new MongoClient(uri);
        try {
            await client.connect();
            const request = (path, method = "GET", body, token) => fetch(new URL(path, base), {
                method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
                body: body == null ? undefined : JSON.stringify(body)
            });
            await checkPostLikes({ db: client.db(), request });
            console.log("Post like checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

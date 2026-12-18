const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkCommunityFeed({ db, request }) {
    const password = randomUUID(), suffix = password.slice(0, 8);
    const hash = await bcrypt.hash(password, 10);
    const accounts = ["Reader", "First", "Second", "Pending", "Friend", "Blocked", "Reverse"].map(name => ({
        _id: new ObjectId(), username: name + suffix, email: name + suffix + "@example.test", password: hash
    }));
    const [reader, first, second, pending, friend, blocked, reverse] = accounts.map(account => account._id);
    const missing = new ObjectId();
    const ids = [...accounts.map(account => account._id), missing];
    const users = db.collection("users"), follows = db.collection("follows"), posts = db.collection("posts");
    const connections = db.collection("connections");
    const pair = (a, b) => [String(a), String(b)].sort().join("_");
    const edge = (from, to, status = "approved") => ({ follower: from, target: to, pairKey: pair(from, to), status });
    const at = new Date(Date.now() - 60000);
    let n = 0;
    function post(author, fields = {}) {
        return { _id: new ObjectId(), author, audience: "everyone", deleted: false, requestId: randomUUID(),
            hour: 1, slot: n++, createdAt: at, caption: "A moment", alt: "A photo", ...fields };
    }
    await users.insertMany(accounts);
    try {
        const tokens = await Promise.all(accounts.slice(0, 2).map(async account => {
            const r = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(r.status, 200); return (await r.json()).token;
        }));
        const feed = (query = {}, actor = 0) => request("/api/v1/feed?" + new URLSearchParams(query), "GET", null, tokens[actor]);
        async function page(query) {
            const response = await feed(query);
            assert.equal(response.status, 200);
            assert.match(response.headers.get("cache-control"), /no-store/);
            return response.json();
        }
        assert.equal((await feed({}, 3)).status, 401);
        assert.deepEqual(await page(), { items: [], next: null, anchor: null, hasNew: false });
        await follows.insertMany([
            edge(reader, first), edge(reader, second), edge(reader, pending, "pending"), edge(reverse, reader),
            edge(reader, blocked), edge(reader, missing)
        ]);
        await connections.insertMany([
            { requester: friend, recipient: reader, pairKey: pair(friend, reader), status: "accepted" },
            { requester: reader, recipient: blocked, pairKey: pair(reader, blocked), status: "blocked", blockedBy: [blocked] }
        ]);
        // Interleave authors at the same timestamp, plus one older post with a higher ObjectId.
        const visible = Array.from({ length: 12 }, (_, i) => post(i % 3 ? first : second));
        visible.push(post(second, { createdAt: new Date(at.getTime() - 1000) }));
        visible.push(...[reader, pending, friend, reverse].map(author => post(author)));
        const sorted = [...visible].sort((a,b) => b.createdAt - a.createdAt || String(b._id).localeCompare(String(a._id)));
        await posts.insertMany([...visible, post(first, { audience: "self" }), post(second, { deleted: true }),
            post(first, { audience: "followers" }), ...[blocked, missing].map(author => post(author))]);
        const head = await page();
        assert.equal(head.items.length, 6); assert.ok(head.next); assert.ok(head.anchor);
        assert.equal(head.hasNew, false);
        for (const row of head.items) {
            assert.deepEqual(Object.keys(row).sort(), ["_id", "alt", "audience", "author", "caption", "createdAt", "username"]);
            assert.equal(row.username, accounts.find(account => String(account._id) === row.author).username);
        }
        const latest = post(first, { createdAt: new Date(at.getTime() + 2000) });
        await posts.insertOne(latest);
        const pinned = await page({ anchor: head.anchor });
        assert.deepEqual(pinned.items, head.items); assert.equal(pinned.hasNew, true);
        const middle = await page({ anchor: head.anchor, before: head.next });
        const tail = await page({ anchor: head.anchor, before: middle.next });
        assert.equal(tail.next, null);
        assert.deepEqual([...head.items, ...middle.items, ...tail.items].map(row => row._id), sorted.map(row => String(row._id)));
        assert.equal((await page()).items[0]._id, String(latest._id));
        // Keep the original time/ID boundary even after its document is deleted.
        await posts.updateOne({ _id: sorted[5]._id }, { $set: { deleted: true } });
        assert.deepEqual((await page({ anchor: head.anchor, before: head.next })).items, middle.items);
        const fresh = await page({ anchor: head.anchor }); assert.ok(fresh.items.every(row => row._id !== String(sorted[5]._id)));
        assert.equal((await feed({ before: head.next })).status, 400);
        assert.equal((await feed({ anchor: "invalid" })).status, 400);
        assert.equal((await feed({ anchor: head.anchor, before: head.anchor })).status, 400);
        assert.equal((await feed({ anchor: head.anchor }, 1)).status, 400);
        assert.equal((await request("/api/safety/blocks/" + reader, "PUT", null, tokens[1])).status, 204);
        const remaining = await page({ anchor: head.anchor });
        assert.ok(remaining.items.length > 0 && remaining.items.every(row => row.author !== String(first)));
        assert.equal(remaining.hasNew, false);
        const photo = await request("/api/v1/posts/" + latest._id + "/photo", "GET", null, tokens[0]);
        assert.equal(photo.status, 404);
        assert.equal((await request("/api/safety/blocks/" + second, "PUT", null, tokens[0])).status, 204);
        assert.ok((await page({ anchor: head.anchor, before: head.next })).items.every(row => ![String(first), String(second)].includes(row.author)));
    } finally {
        await posts.deleteMany({ author: { $in: ids } });
        await follows.deleteMany({ follower: { $in: ids } });
        await connections.deleteMany({ requester: { $in: ids } });
        await db.collection("devicesessions").deleteMany({ userId: { $in: ids } });
        await users.deleteMany({ _id: { $in: ids } });
    }
}
module.exports = checkCommunityFeed;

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
            await checkCommunityFeed({ db: client.db(), request });
            console.log("Community feed checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

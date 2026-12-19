const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkCommunityFeed({ db, request }) {
    const password = randomUUID(), suffix = password.slice(0, 8);
    const hash = await bcrypt.hash(password, 10);
    const accounts = ["Reader", "First", "Second", "Pending", "Friend", "Blocked", "Reverse", "Stranger"].map(name => ({
        _id: new ObjectId(), username: name + suffix, email: name + suffix + "@example.test", password: hash
    }));
    const [reader, first, second, pending, friend, blocked, reverse, stranger] = accounts.map(account => account._id);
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
        const tokens = await Promise.all([accounts[0], accounts[1], accounts[0]].map(async account => {
            const r = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(r.status, 200); return (await r.json()).token;
        }));
        const feed = (query = {}, actor = 0) => request("/api/v1/feed?" + new URLSearchParams(query), "GET", null, tokens[actor]);
        async function page(query, actor = 0) {
            const response = await feed(query, actor);
            assert.equal(response.status, 200);
            assert.match(response.headers.get("cache-control"), /no-store/);
            return response.json();
        }
        const itemIds = rows => rows.map(row => String(row._id));
        async function walk(head, actor = 0) {
            const rows = [...head.items];
            let cursor = head.next;
            while (cursor) {
                assert.ok(rows.length < 120, "a cursor must advance");
                assert.ok(cursor.length <= 672, "bounded continuation");
                const batch = await page({ anchor: head.anchor, before: cursor }, actor);
                assert.equal(batch.anchor, head.anchor);
                assert.ok(batch.items.length <= 6);
                if (batch.next) assert.equal(batch.items.length, 6);
                rows.push(...batch.items);
                cursor = batch.next;
            }
            assert.equal(new Set(itemIds(rows)).size, rows.length);
            return rows;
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
        visible.push(...[reader, pending, friend, reverse, stranger].map(author => post(author)));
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
        assert.deepEqual(await page(), head);
        const original = await walk(head);
        assert.ok(original.some(row => row.author === String(stranger)));
        assert.deepEqual(itemIds(original).sort(), itemIds(sorted).sort());
        const otherLogin = await page({}, 2);
        assert.notEqual(otherLogin.anchor, head.anchor);
        assert.deepEqual(itemIds(await walk(otherLogin, 2)).sort(), itemIds(original).sort());
        assert.equal((await feed({ anchor: head.anchor }, 2)).status, 400);
        assert.equal((await feed({ anchor: otherLogin.anchor, before: head.next }, 2)).status, 400);
        const latest = post(first, { createdAt: new Date(at.getTime() + 2000) });
        await posts.insertOne(latest);
        const pinned = await page({ anchor: head.anchor });
        assert.deepEqual(pinned.items, head.items); assert.equal(pinned.hasNew, true);
        const middle = await page({ anchor: head.anchor, before: head.next });
        const tail = await page({ anchor: head.anchor, before: middle.next });
        assert.equal(tail.next, null);
        assert.deepEqual([...head.items, ...middle.items, ...tail.items], original);
        const updated = await page();
        assert.ok((await walk(updated)).some(row => row._id === String(latest._id)));
        assert.equal((await feed({ anchor: updated.anchor, before: head.next })).status, 400);
        const altered = head.next.split(".");
        altered[1] = (altered[1][0] === "a" ? "b" : "a") + altered[1].slice(1);
        assert.equal((await feed({ anchor: head.anchor, before: altered.join(".") })).status, 400);
        assert.equal((await feed({ anchor: head.anchor, before: head.next + "x" })).status, 400);
        assert.equal((await feed({ anchor: head.anchor, before: "x".repeat(700) })).status, 400);
        // An emitted row can disappear without moving a cursor or repeating a neighbor.
        const removed = head.items[5]._id;
        await posts.updateOne({ _id: new ObjectId(removed) }, { $set: { deleted: true } });
        assert.deepEqual((await page({ anchor: head.anchor, before: head.next })).items, middle.items);
        const fresh = await page({ anchor: head.anchor });
        assert.ok(fresh.items.every(row => row._id !== removed));
        // Previously queued IDs do not confer access.
        const hidden = middle.items[0]._id;
        await posts.updateOne({ _id: new ObjectId(hidden) }, { $set: { audience: "self" } });
        const afterHide = await walk(head);
        assert.deepEqual(itemIds(afterHide), itemIds(original).filter(id => id !== hidden));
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

        // Cross several recency windows, including a tied timestamp and a removed
        // chronological boundary. Keep all eligible stranger posts exactly once.
        const batch = Array.from({ length: 61 }, (_, i) => post(stranger, {
            createdAt: new Date(+at + 10000 + Math.floor(i / 3) * 50)
        }));
        await posts.insertMany(batch);
        const start = await page();
        const full = await walk(start);
        const newest = itemIds(batch.slice(-24)).sort();
        assert.deepEqual(itemIds(full.slice(0, 24)).sort(), newest);
        assert.deepEqual(itemIds(full.slice(24, 48)).sort(), itemIds(batch.slice(-48, -24)).sort());
        assert.deepEqual(itemIds(full.filter(r => r.author === String(stranger) && newest.includes(r._id))).sort(), newest);
        assert.ok(itemIds(batch).every(id => itemIds(full).includes(id)));
        assert.deepEqual(await walk(await page({ anchor: start.anchor })), full);
        const flushed = [batch.at(-24)._id, new ObjectId(full[8]._id), new ObjectId(full[15]._id)];
        await posts.updateMany({ _id: { $in: flushed } }, { $set: { deleted: true } });
        const newPost = post(stranger, { createdAt: new Date(+at + 20000) });
        await posts.insertOne(newPost);
        const rest = (await walk(start)).slice(6);
        assert.deepEqual(itemIds(rest), itemIds(full.slice(6)).filter(id => !flushed.some(x => String(x) === id)));
        assert.equal((await page({ anchor: start.anchor, before: start.next })).hasNew, true);
        assert.ok(!itemIds(rest).includes(String(newPost._id)));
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

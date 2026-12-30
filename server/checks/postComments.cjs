const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkPostComments({ db, request, baseURL }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = ["Owner", "Reader", "Peer", "Friend"].map(prefix => ({
        _id: new ObjectId(), username: prefix + password.slice(0, 8), email: prefix + password + "@example.test", password: hash
    }));
    const ids = accounts.map(user => user._id), [owner, reader, peer, friend] = ids;
    const posts = db.collection("posts"), comments = db.collection("postcomments"), reports = db.collection("messagereports");
    const follows = db.collection("follows"), connections = db.collection("connections");
    const pair = (a,b) => [String(a), String(b)].sort().join("_");
    const post = (author, audience, slot) => ({ _id: new ObjectId(), author, audience, slot, createdAt: new Date(),
        requestId: randomUUID(), hour: 1, deleted: false, alt: "Garden", caption: "Example" });
    const shared = post(owner, "everyone", 0), privatePost = post(owner, "self", 1);
    await db.collection("users").insertMany(accounts);
    try {
        const tokens = await Promise.all(accounts.map(async account => {
            const res = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(res.status, 200); return (await res.json()).token;
        }));
        const image = await require("sharp")({ create: { width: 4, height: 5, channels: 3, background: "green" } }).png().toBuffer();
        const publishId = randomUUID();
        async function publish(setting) {
            const form = new FormData();
            form.set("photo", new Blob([image], { type: "image/png" }), "garden.png");
            form.set("alt", "Garden"); form.set("audience", "everyone"); form.set("caption", "");
            if (setting !== undefined) form.set("commentsEnabled", setting);
            return fetch(baseURL + "/api/v1/posts/" + publishId, { method: "POST", body: form, headers: { Authorization: "Bearer " + tokens[0] } });
        }
        const call = (who, method, path = "", body, id = shared._id) =>
            request("/api/v1/posts/" + id + "/comments" + path, method, body, tokens[who]);
        async function page(who, before) {
            const r = await call(who, "GET", before ? "?before=" + before : "");
            assert.equal(r.status, 200); assert.match(r.headers.get("cache-control"), /no-store/);
            return r.json();
        }
        const body = text => ({ text, requestId: randomUUID() });
        const edge = (a,b) => ({ follower: a, target: b, status: "approved", pairKey: pair(a,b) });
        await follows.insertMany([edge(reader, owner), edge(peer, owner)]);
        await connections.insertOne({ requester: owner, recipient: friend, pairKey: pair(owner, friend), status: "accepted" });
        await posts.insertMany([shared, privatePost]);
        assert.deepEqual(await page(0), { enabled: true, isOwner: true, items: [], next: null });
        assert.equal((await publish("invalid")).status, 400);
        const locked = await publish("false"); assert.equal(locked.status, 201);
        const lockedId = (await locked.json()).id;
        assert.equal((await publish("false")).status, 200); assert.equal((await publish()).status, 409);
        assert.equal((await (await call(1, "GET", "", null, lockedId)).json()).enabled, false);
        assert.equal((await call(1, "POST", "", body("locked"), lockedId)).status, 409);
        assert.equal((await call(-1, "GET")).status, 401);
        assert.equal((await call(3, "GET")).status, 200);
        assert.equal((await call(1, "GET", "", null, privatePost._id)).status, 404);
        assert.equal((await call(0, "POST", "", body("Private note"), privatePost._id)).status, 201);
        for (const payload of [body("   "), body("x".repeat(501)), { text: "ok", requestId: "invalid" }]) {
            assert.equal((await call(1, "POST", "", payload)).status, 400);
        }
        const draft = body("  A sunny afternoon  ");
        const sends = await Promise.all(Array.from({ length: 6 }, () => call(1, "POST", "", draft)));
        assert.deepEqual(sends.map(r => r.status).sort(), [200,200,200,200,200,201]);
        const values = await Promise.all(sends.map(r => r.json()));
        const id = values[0].id, oid = new ObjectId(id);
        assert.ok(values.every(row => row.id === id));
        assert.equal((await call(1, "POST", "", { ...draft, text: "different" })).status, 409);
        const [item] = (await page(2)).items;
        assert.deepEqual(Object.keys(item).sort(), ["_id","createdAt","mine","text","username"]);
        assert.equal((await (await call(1, "GET", "?sync=1")).json()).items[0].requestId, draft.requestId);
        assert.equal((await (await call(2, "GET", "?sync=1")).json()).items[0].requestId, undefined);
        const feed = await request("/api/v1/feed?include=likes&saved=me&counts=1&limit=20", "GET", null, tokens[2]);
        assert.equal((await feed.json()).items.find(p => p._id === String(shared._id)).commentCount, 1);
        assert.equal(item.text, draft.text.trim()); assert.equal(item.mine, false);
        assert.equal((await page(1)).items[0].mine, true);
        assert.equal((await call(2, "DELETE", "/" + id)).status, 404);
        assert.equal((await call(2, "PUT", "/settings", { enabled: false })).status, 404);
        assert.equal((await call(0, "PUT", "/settings", { enabled: false })).status, 200);
        assert.equal((await page(1)).enabled, false);
        assert.equal((await call(1, "POST", "", body("closed"))).status, 409);
        assert.equal((await call(1, "POST", "", draft)).status, 200);
        assert.equal((await call(0, "PUT", "/settings", { enabled: true })).status, 200);

        // Older comments are reportable and each reporter receives a separate private receipt.
        const at = new Date(Date.now() - 2 * 86400000);
        await comments.updateOne({ _id: oid }, { $set: { createdAt: at } });
        const path = "/" + id + "/reports", feedback = { reason: "other", details: "Example", excerpt: "ignore this" };
        assert.equal((await call(1, "POST", path, feedback)).status, 404);
        const receipts = [];
        for (const who of [2,0]) {
            const res = await call(who, "POST", path, feedback); assert.equal(res.status, 201);
            const { receipt } = await res.json(); receipts.push(receipt);
            const duplicate = await call(who, "POST", path, feedback);
            assert.equal(duplicate.status, 200); assert.equal((await duplicate.json()).receipt, receipt);
            const r = await request("/api/safety/message-receipts", "GET", null, tokens[who]);
            const summary = (await r.json()).receipts.find(row => row.receipt === receipt);
            assert.equal(summary.source, "comment"); assert.equal(summary.excerpt, undefined);
        }
        assert.notEqual(...receipts);
        const report = await reports.findOne({ comment: oid }); assert.equal(report.excerpt, draft.text.trim());
        assert.equal(String(report.post), String(shared._id));
        const block = { pairKey: pair(reader, peer), requester: reader, recipient: peer, status: "blocked", blockedBy: [reader] };
        await connections.insertOne(block); assert.equal((await page(2)).items.length, 0);
        assert.equal((await call(2, "POST", path, feedback)).status, 404);
        await connections.deleteOne({ pairKey: block.pairKey });
        await connections.insertOne({ ...block, pairKey: pair(owner, reader), requester: owner, recipient: reader, blockedBy: [owner] });
        assert.equal((await page(2)).items.length, 0); assert.equal((await call(1, "GET")).status, 404);
        await connections.deleteOne({ pairKey: pair(owner, reader) });

        const older = Array.from({ length: 14 }, (_, slot) => ({ post: shared._id, postOwner: owner, sender: owner,
            requestId: randomUUID(), publicThread: true, text: "Entry " + slot, createdAt: at, minute: 1, slot, deleted: false }));
        await comments.insertMany(older);
        const head = await page(2); assert.equal(head.items.length, 10);
        const tail = await page(2, head.next); assert.equal(tail.next, null);
        assert.equal(new Set([...head.items,...tail.items].map(row => row._id)).size, 15);
        assert.equal((await call(0, "GET", "?before=" + head.next)).status, 400);
        assert.equal((await call(0, "GET", "?before=bad")).status, 400);
        assert.equal((await call(0, "DELETE", "/" + id)).status, 204);
        assert.equal((await call(1, "POST", "", draft)).status, 409);
        assert.equal((await comments.findOne({ _id: oid })).text, undefined);
        const remainingMs = 60000 - Date.now() % 60000;
        if (remainingMs < 2000) await new Promise(resolve => setTimeout(resolve, remainingMs + 10));
        const quota = await Promise.all(Array.from({ length: 9 }, (_,i) => call(2, "POST", "", body("Quota " + i))));
        assert.equal(quota.filter(r => r.status === 201).length, 8);
        assert.equal(quota.filter(r => r.status === 429).length, 1);
        await connections.insertOne({ ...block, pairKey: pair(owner, reader), requester: owner, recipient: reader, blockedBy: [reader] });
        assert.equal((await call(1, "GET")).status, 404);
        assert.equal((await call(1, "POST", "", body("removed"))).status, 404);
        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[2])).status, 200);
        assert.equal(await comments.countDocuments({ sender: peer }), 0);
        assert.equal((await request("/api/v1/posts/" + shared._id, "DELETE", null, tokens[0])).status, 204);
        assert.equal(await comments.countDocuments({ post: shared._id }), 0);
        assert.equal((await call(0, "GET")).status, 404);
        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[0])).status, 200);
        assert.equal(await comments.countDocuments({ post: privatePost._id }), 0);
    } finally {
        const all = { $in: ids };
        await comments.deleteMany({ postOwner: all }); await posts.deleteMany({ author: all });
        await reports.deleteMany({ reporter: all }); await follows.deleteMany({ follower: all });
        await connections.deleteMany({ requester: all }); await db.collection("devicesessions").deleteMany({ userId: all });
        await db.collection("users").deleteMany({ _id: all });
    }
}
module.exports = checkPostComments;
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
            await checkPostComments({ db: client.db(), request, baseURL: base });
            console.log("Post comment checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkActivity({ db, request }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = Array.from({ length: 17 }, (_, i) => ({
        _id: new ObjectId(), username: "Act" + i + password.slice(0, 6),
        email: "act" + i + password + "@example.test", password: hash
    }));
    const ids = accounts.map(a => a._id), [owner, actor, other] = ids;
    const users = db.collection("users"), posts = db.collection("posts"), comments = db.collection("postcomments");
    const follows = db.collection("follows"), links = db.collection("connections");
    const tokens = [];
    const api = (who, path, method = "GET", body) => request(path, method, body, tokens[who]);
    const get = (view, who = 0) => api(who, "/api/v1/activity/" + view);
    async function page(path) {
        const res = await get(path);
        assert.equal(res.status, 200); assert.match(res.headers.get("cache-control"), /no-store/);
        return res.json();
    }
    const pair = peer => [String(owner), String(peer)].sort().join("_");
    const now = Date.now(), at = offset => new Date(now + offset);
    await users.insertMany(accounts);
    try {
        for (const { email } of accounts.slice(0, 3)) {
            const login = await api(-1, "/api/auth/login", "POST", { email, password });
            assert.equal(login.status, 200); tokens.push((await login.json()).token);
        }
        const notices = db.collection("notifications");
        const likes = [actor, other].map((id, i) => ({ _id: new ObjectId(), actor: id, recipient: owner,
            type: "like", target: String(owner), createdAt: at(i - 10000), read: false }));
        await notices.insertMany(likes);
        const grouped = await page("notifications");
        assert.equal(grouped.items.length, 1);
        assert.equal(grouped.items[0].actorCount, 2);
        assert.ok(grouped.sync);
        const resume = "notifications?since=" + encodeURIComponent(grouped.sync);
        const same = await page(resume);
        assert.equal(same.unchanged, true);
        assert.equal(Object.hasOwn(same, "items"), false);
        const otherAccount = await (await get(resume, 1)).json();
        assert.deepEqual(otherAccount.items, []);
        assert.ok(!otherAccount.unchanged);
        assert.equal((await page("unread")).count, 1);
        const mark = who => api(who, "/api/v1/activity/seen", "PUT", { items: grouped.items });
        assert.equal((await mark(1)).status, 204);
        assert.equal((await page("unread")).count, 1);
        await notices.insertOne({ recipient: owner, actor: ids[4], type: "like", target: String(owner),
            createdAt: at(-500), read: false });
        const changed = await page(resume);
        assert.equal(changed.items[0].actorCount, 3);
        assert.equal(changed.items[0].read, false);
        assert.equal((await mark(0)).status, 204);
        assert.equal(await notices.countDocuments({recipient: owner, read: true}), 2);
        assert.equal((await page("unread")).count, 1);
        assert.equal((await api(0, "/api/v1/activity/seen", "PUT", { items: (await page("notifications")).items })).status, 204);
        assert.equal((await page("unread")).count, 0);
        const seen = await page("notifications?since=" + encodeURIComponent(changed.sync));
        assert.equal(seen.items[0].read, true);
        assert.equal((await get("requests", -1)).status, 401);
        assert.equal((await get("comments/nope")).status, 404);
        assert.equal((await get("unknown")).status, 404);
        assert.deepEqual((await page("requests")).items, []);
        await follows.insertOne({ follower: actor, target: owner, pairKey: pair(actor), status: "pending" });
        assert.deepEqual((await page("requests")).items, []);
        const ask = await api(1, "/api/connections/request/" + owner, "POST");
        assert.equal(ask.status, 201);
        const connection = (await ask.json()).connection.id;
        assert.deepEqual((await (await get("requests", 1)).json()).items, []);
        const summary = (await page("requests")).items;
        assert.equal(summary.length, 1);
        assert.equal(summary[0].username, accounts[1].username);
        assert.deepEqual(new Set(summary[0].requests.map(r => r.kind)), new Set(["connection"]));
        assert.equal((await get("requests/" + actor, 2)).status, 404);
        assert.equal((await api(0, "/api/v1/notification-mutes/" + actor, "PUT")).status, 200);
        assert.deepEqual((await page("requests")).items, []);
        assert.equal((await get("requests/" + actor)).status, 404);
        assert.equal((await api(0, "/api/v1/notification-mutes/" + actor, "DELETE")).status, 200);
        assert.equal((await api(0, "/api/connections/" + connection + "/reject", "PUT")).status, 200);
        assert.equal((await get("requests/" + actor)).status, 404);
        // Old connections without timestamps still use the ObjectId creation time.
        await links.insertMany(ids.slice(2).map(peer => ({ requester: peer, recipient: owner, pairKey: pair(peer), status: "pending" })));
        const first = await page("requests"), next = await page("requests?before=" + first.next);
        assert.equal(first.items.length, 12); assert.equal(next.items.length, 3); assert.equal(next.next, null);
        assert.equal(new Set([...first.items, ...next.items].map(r => r._id)).size, 15);
        assert.equal((await get("comments?before=" + first.next)).status, 400);
        assert.equal((await get("requests?before=" + first.next, 2)).status, 400);
        assert.equal((await get("requests?before=invalid")).status, 400);
        const postIds = Array.from({ length: 14 }, () => new ObjectId());
        await posts.insertMany(postIds.map((_id, slot) => ({ _id, author: owner, deleted: false, audience: "everyone",
            hour: 0, slot, requestId: randomUUID(), createdAt: at(-60000) })));
        const slotBySender = new Map();
        function makeComment(post, sender, text, age, deleted = false) {
            const slot = (slotBySender.get(sender) || 0) + 1;
            slotBySender.set(sender, slot);
            return { _id: new ObjectId(), post, postOwner: owner, sender, requestId: randomUUID(),
                minute: 1, slot, createdAt: at(age), deleted, text };
        }
        const featured = postIds[0];
        await comments.insertMany([
            ...postIds.map(id => makeComment(id, actor, "Existing comment", -30000)),
            ...Array.from({ length: 6 }, (_, i) => makeComment(featured, other, "New " + i, -10000 + i)),
            makeComment(featured, owner, "Own comment", -500), makeComment(featured, new ObjectId(), "Deleted account", -300),
            makeComment(featured, other, "Past window", -31 * 86400000), makeComment(featured, actor, "Deleted", -60, true)
        ]);
        const feed = await page("comments");
        assert.deepEqual(Object.keys(feed.items[0]).sort(), ["_id", "count", "createdAt"]);
        assert.equal(feed.items[0].count, 7); assert.equal(feed.items[0]._id, String(featured));
        const newest = makeComment(postIds[13], actor, "Arrived since page one", Date.now() - now + 5);
        await comments.insertOne(newest);
        const tail = await page("comments?before=" + feed.next);
        assert.equal(tail.items.length, 2);
        assert.equal(new Set([...feed.items, ...tail.items].map(r => r._id)).size, 14);
        assert.equal((await get("comments/" + featured, 1)).status, 404);
        let detail = await page("comments/" + featured);
        assert.deepEqual(detail.comments.map(c => c.text), ["New 5", "New 4", "New 3", "New 2", "New 1"]);
        await api(0, "/api/v1/notification-mutes/" + other, "PUT");
        detail = await page("comments/" + featured);
        assert.deepEqual(detail.comments.map(c => c.text), ["Existing comment"]);
        await links.insertOne({ requester: actor, recipient: owner, pairKey: pair(actor), status: "blocked", blockedBy: [actor] });
        assert.equal((await get("comments/" + featured)).status, 404);
        assert.deepEqual((await page("comments")).items, []);
        // A stale follow row coexisting with a block must stay private.
        await follows.updateOne({ follower: actor, target: owner }, { $set: { status: "pending" } });
        assert.equal((await get("requests/" + actor)).status, 404);
        await api(0, "/api/v1/notification-mutes/" + other, "DELETE");
        await posts.updateOne({ _id: featured }, { $set: { deleted: true } });
        assert.equal((await get("comments/" + featured)).status, 404);
        assert.deepEqual((await page("comments")).items, []);
    } finally {
        const all = { $in: ids };
        await comments.deleteMany({ postOwner: owner }); await posts.deleteMany({ author: owner });
        await links.deleteMany({ $or: [{ requester: all }, { recipient: all }] });
        await db.collection("notifications").deleteMany({ recipient: { $in: ids } });
        await follows.deleteMany({ target: owner }); await db.collection("notificationmutes").deleteMany({ recipient: owner });
        await db.collection("devicesessions").deleteMany({ userId: all }); await users.deleteMany({ _id: all });
    }
}
module.exports = checkActivity;
if (require.main === module) (async () => {
    const { TEST_API_URL, TEST_MONGO_URI } = process.env;
    if (!TEST_API_URL || !TEST_MONGO_URI) throw new Error("Set the API URL and MongoDB URI of a disposable test installation.");
    const client = await MongoClient.connect(TEST_MONGO_URI);
    try {
        const request = (path, method, body, token) => fetch(new URL(path, TEST_API_URL), {
            method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
            body: body == null ? undefined : JSON.stringify(body)
        });
        await checkActivity({ db: client.db(), request });
        console.log("Activity checks passed.");
    } finally { await client.close(); }
})().catch(err => { console.error(err.stack); process.exitCode = 1; });

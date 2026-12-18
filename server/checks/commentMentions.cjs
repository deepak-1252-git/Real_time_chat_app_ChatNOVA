const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkMentions({ db, request }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = ["Maker", "Writer", "Reader", "Guest"].map(label => ({
        _id: new ObjectId(), username: label + password.slice(0, 6), email: label + password + "@example.test", password: hash
    }));
    const [author, sender, target, guest] = accounts.map(a => a._id);
    const all = { $in: accounts.map(a => a._id) };
    const users = db.collection("users"), posts = db.collection("posts"), rows = db.collection("postcomments");
    const follows = db.collection("follows"), blocks = db.collection("connections");
    const tokens = [], post = new ObjectId(), privatePost = new ObjectId();
    const pair = (a,b) => [String(a), String(b)].sort().join("_");
    const approved = follower => ({ follower, target: author, status: "approved", pairKey: pair(follower, author) });
    const api = (who, path, method = "GET", body) => request(path, method, body, tokens[who]);
    const activity = (path = "", who = 2) => api(who, "/api/v1/activity/mentions" + path);
    async function detail(id = post, query = "") {
        const result = await activity("/" + id + query);
        assert.equal(result.status, 200);
        assert.match(result.headers.get("cache-control"), /no-store/);
        return result.json();
    }
    async function absent(who = 2) {
        assert.deepEqual((await (await activity("", who)).json()).items, []);
        assert.equal((await activity("/" + post, who)).status, 404);
    }
    async function send(who, text, id = post, requestId = randomUUID()) {
        const result = await api(who, "/api/v1/posts/" + id + "/comments", "POST", { text, requestId });
        assert.equal(result.status, 201);
        return (await result.json()).id;
    }
    async function mute(peer, method) {
        assert.equal((await api(2, "/api/v1/notification-mutes/" + peer, method)).status, 200);
    }
    await users.insertMany(accounts);
    try {
        for (const a of accounts) {
            const login = await api(-1, "/api/auth/login", "POST", { email: a.email, password });
            assert.equal(login.status, 200); tokens.push((await login.json()).token);
        }
        await follows.insertMany([approved(sender), approved(target)]);
        await posts.insertMany([post, privatePost].map((_id, slot) => ({
            _id, author, hour: 1, slot, deleted: false, requestId: randomUUID(), audience: slot ? "self" : "everyone"
        })));
        assert.equal((await activity("", -1)).status, 401);
        const handles = accounts.map(a => "@" + a.username);
        const [ownerName, senderName, name, guestName] = handles;
        const body = "Hello (" + name + "), " + name + "! " + [ownerName, senderName, guestName].join(" ");
        const key = randomUUID(), id = await send(1, body, post, key);
        const replay = await api(1, "/api/v1/posts/" + post + "/comments", "POST", { text: body, requestId: key });
        assert.deepEqual(await replay.json(), { id });
        const group = (await (await activity()).json()).items[0];
        assert.deepEqual(Object.keys(group).sort(), ["_id", "count", "createdAt"]); assert.equal(group.count, 1);
        assert.equal((await detail()).comments[0].text, body); assert.equal((await activity("/" + post, 0)).status, 200);
        await absent(1);
        assert.equal((await activity("/" + post, 3)).status, 200);
        // The recipient was named at creation. A subsequent rename cannot transfer the mention.
        await send(0, name, privatePost); assert.equal((await activity("/" + privatePost)).status, 404);
        await send(1, ["test" + name + ".com", "https://example.test/" + name, "@" + name, name.toLowerCase(),
            "word" + name, name + "x", name + "_longusername123456789"].join(" "));
        assert.equal((await detail()).comments.length, 1);

        // Threads retain their access rules after mention creation.
        await follows.deleteOne(approved(target));
        assert.equal((await detail()).comments.length, 1);
        for (const [a, b] of [[sender, target], [author, target], [sender, author]]) {
            const block = { requester: a, recipient: b, pairKey: pair(a,b), status: "blocked", blockedBy: [a] };
            await blocks.insertOne(block); await absent(); await blocks.deleteOne({ pairKey: block.pairKey });
        }
        await mute(sender, "PUT"); await send(1, "Muted " + name); await absent(); await mute(sender, "DELETE");
        assert.equal((await detail()).comments.length, 1);
        await mute(author, "PUT"); await send(1, "Muted owner " + name); await absent(); await mute(author, "DELETE");
        assert.equal((await detail()).comments.length, 1);
        await posts.updateOne({ _id: post }, { $set: { audience: "self" } }); await absent();
        await posts.updateOne({ _id: post }, { $set: { audience: "everyone" } });
        const oldName = accounts[2].username, replacement = "Renamed" + password.slice(0, 6);
        assert.equal((await api(2, "/api/users/me", "PUT", { username: replacement })).status, 200);
        assert.equal((await api(3, "/api/users/me", "PUT", { username: oldName })).status, 200);
        assert.equal((await detail()).comments[0].text, body); assert.equal((await (await activity("", 3)).json()).items[0].count, 1);
        const legacy = { _id: new ObjectId(), post, postOwner: author, sender, createdAt: new Date(),
            text: name, requestId: randomUUID(), minute: 1, slot: 0, deleted: false };
        await rows.insertOne(legacy); assert.equal((await (await activity("", 3)).json()).items[0].count, 1);
        const rootTime = Date.now() - 60000;
        const extra = Array.from({ length: 7 }, (_, i) => ({
            ...legacy, publicThread: true, _id: new ObjectId(), mentionRecipients: [target], text: "Mention " + i,
            createdAt: new Date(rootTime), slot: i + 1, requestId: randomUUID()
        }));
        await rows.insertMany(extra);
        const first = await detail(), older = await detail(post, "?before=" + first.next);
        assert.equal(first.comments.length, 5); assert.equal(older.comments.length, 3);
        assert.equal(new Set([...first.comments, ...older.comments].map(row => row._id)).size, 8);
        assert.equal(older.next, null);
        assert.equal((await activity("/" + post + "?before=" + first.next, 3)).status, 400);
        assert.equal((await activity("/" + privatePost + "?before=" + first.next)).status, 400);
        assert.equal((await activity("?before=" + first.next)).status, 400);
        const stale = new Date(Date.now() - 31 * 86400000);
        await rows.updateMany({ _id: { $in: extra.map(row => row._id) } }, { $set: { createdAt: stale } });
        assert.equal((await detail()).comments.length, 1);
        assert.equal((await api(1, "/api/v1/posts/" + post + "/comments/" + id, "DELETE")).status, 204);
        await absent(); assert.ok(!(await rows.findOne({ _id: new ObjectId(id) })).mentionRecipients);
        await send(1, "New @" + replacement);
        await posts.updateOne({ _id: post }, { $set: { deleted: true } }); await absent();
        assert.equal((await api(2, "/api/users/me", "DELETE", { password })).status, 200);
        assert.equal(await rows.countDocuments({ mentionRecipients: target }), 0);
    } finally {
        await rows.deleteMany({ postOwner: author }); await posts.deleteMany({ author });
        await db.collection("notificationmutes").deleteMany({ recipient: all });
        await blocks.deleteMany({ requester: all }); await follows.deleteMany({ target: author });
        await db.collection("devicesessions").deleteMany({ userId: all }); await users.deleteMany({ _id: all });
    }
}
module.exports = checkMentions;
if (require.main === module) (async () => {
    const { TEST_API_URL, TEST_MONGO_URI } = process.env;
    if (!TEST_API_URL || !TEST_MONGO_URI) throw new Error("Set the API URL and MongoDB URI of a disposable test installation.");
    const client = await MongoClient.connect(TEST_MONGO_URI);
    try {
        const request = (path, method, body, token) => fetch(new URL(path, TEST_API_URL), {
            method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
            body: body == null ? undefined : JSON.stringify(body)
        });
        await checkMentions({ db: client.db(), request });
        console.log("Comment mention checks passed.");
    } finally { await client.close(); }
})().catch(err => { console.error(err.stack); process.exitCode = 1; });

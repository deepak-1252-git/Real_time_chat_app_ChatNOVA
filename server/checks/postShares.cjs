const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

module.exports = async function postShares({ db, request }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const users = ["Sender", "Peer", "Author", "Stranger"].map(name => ({
        _id: new ObjectId(), username: name + password.slice(0, 8),
        email: name.toLowerCase() + password + "@example.test", password: hash
    }));
    const portrait = "/fixture/profile.jpg";
    users[2].profilePicture = portrait;
    const ids = users.map(row => row._id);
    const [sender, peer, author, stranger] = ids;
    const key = () => Date.now() + "." + randomUUID();
    const edge = (requester, recipient, status) => ({
        requester, recipient, pairKey: [String(requester), String(recipient)].sort().join("_"), status
    });
    const photo = (owner, audience, slot) => ({
        _id: new ObjectId(), author: owner, audience, deleted: false, requestId: randomUUID(),
        createdAt: new Date(), caption: "Caption stays here", alt: "Test", hour: 1, slot
    });
    const posts = db.collection("posts"), links = db.collection("connections"), messages = db.collection("messages");
    const shared = photo(author, "everyone", 0), mine = photo(sender, "everyone", 1);
    const restricted = photo(sender, "self", 2);
    const friends = edge(sender, peer, "accepted");
    const filter = { sender };
    try {
        await db.collection("users").insertMany(users);
        await posts.insertMany([shared, mine, restricted]);
        await links.insertMany([friends, edge(sender, stranger, "pending")]);
        const login = await request("/api/auth/login", "POST", { email: users[0].email, password });
        assert.equal(login.status, 200);
        const { token } = await login.json();
        const endpoint = row => "/api/v1/posts/" + row._id + "/share";
        const send = (row, target = peer, id = key()) => request(endpoint(row), "POST",
            { receiverId: String(target), clientMessageId: id, message: "ignored", ownerId: String(stranger) }, token);
        assert.equal((await request(endpoint(shared), "POST", {})).status, 401);
        assert.equal((await send(shared, sender)).status, 400);
        assert.equal((await send(shared, peer, "bad")).status, 400);
        assert.equal((await send(shared, "bad")).status, 400);
        assert.equal((await send(restricted)).status, 404);
        assert.equal((await send(shared, stranger)).status, 404);
        assert.equal((await send(shared, author)).status, 404);
        assert.equal(await messages.countDocuments(filter), 0);

        const id = key();
        const attempts = await Promise.all([send(shared, peer, id), send(shared, peer, id)]);
        assert.deepEqual(attempts.map(r => r.status).sort(), [200, 201]);
        const [one, two] = await Promise.all(attempts.map(r => r.json()));
        assert.equal(one.message._id, two.message._id);
        assert.equal(one.message.message, "/posts/" + shared._id);
        assert.equal(one.message.senderId, String(sender));
        assert.equal(one.message.receiverId, String(peer));
        assert.equal((await send(mine, peer, id)).status, 409);
        assert.equal((await send(mine)).status, 201);
        const saved = await request("/api/v1/posts/" + shared._id + "/save", "PUT", null, token);
        assert.equal(saved.status, 200);
        const bookmarks = await request("/api/v1/posts/saved?include=likes&byline=1", "GET", null, token);
        const [bookmark] = (await bookmarks.json()).items;
        assert.equal(bookmark.saved, true);
        const root = "/api/v1/posts/";
        const read = async path => (await request(path, "GET", null, token)).json();
        const linked = await read(root + shared._id + "?view=detail&byline=1");
        const profile = await read(root + "by/" + author + "?byline=1");
        const feed = await read("/api/v1/feed?byline=1");
        for (const post of [bookmark, linked, profile.items[0], feed.items.find(row => row._id === String(shared._id))]) {
            assert.equal(post.username, users[2].username);
            assert.equal(post.profilePicture, portrait);
            assert.equal(post.email, undefined);
        }
        assert.equal((await read(root + shared._id + "?view=detail")).profilePicture, undefined);
        assert.deepEqual(bookmark.reaction, { liked: false, count: 0 });

        for (const who of [peer, sender]) {
            const block = edge(author, who, "blocked");
            await links.insertOne(block);
            assert.equal((await send(shared)).status, 404);
            assert.equal((await send(shared, peer, id)).status, 404);
            await links.deleteOne({ _id: block._id });
        }
        await posts.updateOne({ _id: shared._id }, { $set: { deleted: true } });
        assert.equal((await send(shared)).status, 404);
        await links.updateOne({ _id: friends._id }, { $set: { status: "blocked" } });
        assert.equal((await send(mine)).status, 404);
        await links.deleteOne({ _id: friends._id });
        assert.equal((await send(mine)).status, 404);
        assert.equal(await messages.countDocuments(filter), 2);
    } finally {
        await messages.deleteMany(filter);
        await db.collection("postsaves").deleteMany({ viewer: sender });
        await posts.deleteMany({ author: { $in: ids } });
        await links.deleteMany({ requester: { $in: ids } });
        await db.collection("devicesessions").deleteMany({ userId: { $in: ids } });
        await db.collection("users").deleteMany({ _id: { $in: ids } });
    }
};

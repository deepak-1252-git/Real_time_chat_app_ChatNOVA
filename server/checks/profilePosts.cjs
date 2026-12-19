const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

async function checkProfilePosts({ db, request, baseURL }) {
    const password = randomUUID(), suffix = password.slice(0, 8);
    const hash = await bcrypt.hash(password, 10);
    const users = ["Owner", "Follower", "Friend"].map(tag => ({
        _id: new ObjectId(), email: tag + suffix + "@example.test", username: tag + suffix, password: hash
    }));
    const ids = users.map(user => user._id), author = ids[0];
    const posts = db.collection("posts");
    await db.collection("users").insertMany(users);
    try {
        const tokens = await Promise.all(users.map(async user => {
            const login = await request("/api/auth/login", "POST", { email: user.email, password });
            assert.equal(login.status, 200);
            return (await login.json()).token;
        }));
        const api = (actor, path, method = "GET", body) => request(path, method, body, tokens[actor]);
        const root = "/api/v1/posts/";
        const image = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#619" } })
            .png().withMetadata().toBuffer();
        async function publish(key, audience = "everyone", photo = image, caption = "Garden") {
            const form = new FormData();
            form.set("photo", new Blob([photo], { type: "image/png" }), "garden.png");
            form.set("caption", caption); form.set("alt", "Purple flowers"); form.set("audience", audience);
            return fetch(baseURL + root + key, { method: "POST", headers: { Authorization: "Bearer " + tokens[0] }, body: form });
        }
        assert.equal((await request(root + "by/me", "GET")).status, 401);
        assert.equal((await publish(randomUUID(), "public")).status, 400);
        assert.equal((await publish(randomUUID(), "everyone", Buffer.alloc(100))).status, 422);
        assert.equal((await publish(randomUUID(), "everyone", Buffer.alloc(10_000_001))).status, 413);
        const wide = await sharp(image).resize(1200, 400).png().toBuffer();
        assert.equal((await publish(randomUUID(), "everyone", wide)).status, 422);
        const caption = Array(3).fill("A".repeat(166)).join("\n");
        const key = randomUUID(), created = await publish(key, "everyone", image, caption);
        assert.equal(created.status, 201);
        const { id } = await created.json();
        assert.equal((await (await publish(key, "everyone", image, caption)).json()).id, id);
        assert.equal((await publish(key, "self")).status, 400);
        assert.equal(await posts.countDocuments({ author }), 1);
        assert.equal((await publish(randomUUID(), "followers")).status, 400);
        assert.equal((await publish(key, "everyone", image, "Changed")).status, 409);
        const privatePost = await (await publish(randomUUID())).json();
        await posts.updateOne({ _id: new ObjectId(privatePost.id) }, { $set: { audience: "self" } });
        const read = (actor, path) => api(actor, root + path);
        const listing = "by/" + author;
        const detail = id + "?view=detail";
        assert.equal((await request(root + detail)).status, 401);
        async function denied(actor, path) {
            const response = await read(actor, path);
            assert.equal(response.status, 404); assert.match(response.headers.get("cache-control"), /no-store/);
            assert.deepEqual(await response.json(), { message: "Post unavailable." });
        }
        const pairKey = [String(author), String(ids[2])].sort().join("_");
        await db.collection("connections").insertOne({ requester: author, recipient: ids[2], status: "accepted", pairKey });
        assert.equal((await read(2, detail)).status, 200);
        await denied(2, privatePost.id);
        const list = await (await read(1, listing)).json();
        assert.deepEqual(list.items.map(p => p._id), [id]);
        assert.deepEqual(Object.keys(list.items[0]).sort(), ["_id", "alt", "audience", "author", "caption", "createdAt"]);
        assert.equal((await (await read(0, "by/me")).json()).items.length, 2);
        await denied(1, privatePost.id); await denied(1, privatePost.id + "/photo");
        await denied(1, privatePost.id + "?view=detail");
        assert.equal((await (await read(0, privatePost.id + "?view=detail")).json()).isOwner, true);
        assert.equal((await api(1, root + id + "/like", "PUT")).status, 200);
        assert.equal((await api(1, root + id + "/save", "PUT")).status, 200);
        const linked = await read(1, detail);
        assert.equal(linked.status, 200); assert.match(linked.headers.get("cache-control"), /no-store/);
        assert.deepEqual(await linked.json(), { ...list.items[0], username: users[0].username, isOwner: false,
            saved: true, reaction: { liked: true, count: 1 } });
        assert.deepEqual(await (await read(0, detail)).json(), { ...list.items[0], username: users[0].username,
            isOwner: true, saved: false, reaction: { liked: false, count: 1 } });
        assert.deepEqual(await (await read(1, id)).json(), list.items[0]);
        const file = await read(1, id + "/photo");
        assert.equal(file.status, 200); assert.match(file.headers.get("cache-control"), /no-store/);
        assert.equal(file.headers.get("content-type"), "image/jpeg");
        const metadata = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
        assert.equal(list.items[0].caption, caption);
        assert.equal(metadata.height, 1500);
        assert.equal(metadata.width, 1200); assert.equal(metadata.exif, undefined);
        assert.equal((await api(1, "/api/messages/" + author)).status, 403);
        assert.equal((await api(1, root + id, "DELETE")).status, 404);

        const now = new Date(Date.now() - 7200000), hour = Math.floor(now / 3600000);
        await posts.insertMany(Array.from({ length: 6 }, (_, slot) => ({ author, requestId: randomUUID(), deleted: false,
            audience: "everyone", caption: "Older", alt: "Flowers", hour, slot, createdAt: now })));
        const head = await (await read(1, listing)).json();
        const tail = await (await read(1, listing + "?before=" + head.next)).json();
        assert.deepEqual([head.items.length, tail.items.length, tail.next], [6, 1, null]);
        assert.equal(new Set([...head.items, ...tail.items].map(post => post._id)).size, 7);
        assert.equal((await read(1, listing + "?before=invalid")).status, 400);
        const share = (actor, postId, confirm = true) => api(actor, root + postId + "/audience", "PUT",
            { audience: "everyone", confirm });
        for (const audience of ["self", "followers"]) {
            const legacy = { _id: new ObjectId(), author, requestId: randomUUID(), audience, deleted: false,
                createdAt: now, hour, slot: audience === "self" ? 10 : 11, alt: "Hidden", photo: image };
            await posts.insertOne(legacy);
            await denied(1, legacy._id); await denied(2, legacy._id + "/photo");
            assert.equal((await share(1, legacy._id)).status, 404);
            assert.equal((await share(0, legacy._id, false)).status, 400);
            await denied(1, legacy._id);
            const comments = root + legacy._id + "/comments";
            assert.equal((await api(0, comments, "POST", { text: "Private reply", requestId: randomUUID() })).status, 201);
            for (let i = 0; i < 2; i++) assert.equal((await share(0, legacy._id)).status, 204);
            assert.equal((await (await read(1, legacy._id)).json()).audience, "everyone");
            assert.equal((await read(1, legacy._id + "/photo")).status, 200);
            assert.deepEqual((await (await api(1, comments)).json()).items, []);
            assert.equal((await (await api(0, comments)).json()).items.length, 1);
            assert.equal((await api(0, root + legacy._id, "DELETE")).status, 204);
            assert.equal((await share(0, legacy._id)).status, 404);
        }
        assert.equal((await api(1, "/api/safety/blocks/" + author, "PUT")).status, 204);
        await denied(1, listing + "?before=" + head.next);
        await denied(1, listing); await denied(1, detail); await denied(1, id + "/photo");
        assert.equal((await api(0, root + id, "DELETE")).status, 204);
        assert.equal((await api(0, root + id, "DELETE")).status, 204);
        await denied(0, detail); await denied(1, detail);
        await denied(0, id); await denied(0, id + "/photo");
        assert.equal((await publish(key, "everyone", image, caption)).status, 409);
        assert.equal((await posts.findOne({ requestId: key })).photo, undefined);
        for (let i = 0; i < 4; i++) assert.equal((await publish(randomUUID())).status, 201);
        assert.equal((await publish(randomUUID())).status, 429);
        assert.equal((await api(0, "/api/users/me", "DELETE", { password })).status, 200);
        assert.equal(await posts.countDocuments({ author }), 0);
    } finally {
        await db.collection("postsaves").deleteMany({ author });
        await db.collection("postlikes").deleteMany({ author });
        await posts.deleteMany({ author });
        await db.collection("follows").deleteMany({ follower: { $in: ids } });
        await db.collection("connections").deleteMany({ $or: [{ requester: { $in: ids } }, { recipient: { $in: ids } }] });
        await db.collection("devicesessions").deleteMany({ userId: { $in: ids } });
        await db.collection("users").deleteMany({ _id: { $in: ids } });
    }
}
module.exports = checkProfilePosts;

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
            await checkProfilePosts({ db: client.db(), request, baseURL: base });
            console.log("Profile post checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

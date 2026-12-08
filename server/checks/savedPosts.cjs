const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkSavedPosts({ db, request }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = ["Maker","Reader","Peer","Friend"].map(name => ({
        _id: new ObjectId(), username: name + password.slice(0, 8), email: name + password + "@example.test", password: hash
    }));
    const ids = accounts.map(a => a._id), [maker, reader, peer, friend] = ids;
    const users = db.collection("users"), posts = db.collection("posts"), saves = db.collection("postsaves");
    const follows = db.collection("follows"), connections = db.collection("connections");
    const pair = (a,b) => [String(a), String(b)].sort().join("_");
    const edge = (from,to) => ({ follower: from, target: to, pairKey: pair(from,to), status: "approved" });
    const root = "/api/v1/posts/";
    const shared = Array.from({length: 9}, (_,i) => ({ _id: new ObjectId(), author: maker, audience: "followers",
        requestId: randomUUID(), hour: 0, slot: i, deleted: false, createdAt: new Date(), alt: "Photo", caption: "View " + i }));
    const privatePost = { ...shared[0], _id: new ObjectId(), requestId: randomUUID(), slot: 9, audience: "self" };
    const own = { ...privatePost, _id: new ObjectId(), requestId: randomUUID(), author: reader };
    const first = shared[0]._id;
    await users.insertMany(accounts);
    try {
        const tokens = await Promise.all(accounts.map(async account => {
            const r = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(r.status, 200);
            return (await r.json()).token;
        }));
        const api = (who, path, method = "GET", body) => request(path, method, body, tokens[who]);
        const action = (who, id, method, body) => api(who, root + id + "/save", method, body);
        async function json(response) {
            const r = await response; assert.equal(r.status, 200);
            assert.match(r.headers.get("cache-control"), /no-store/); return r.json();
        }
        const list = (who, query = "") => json(api(who, root + "saved" + query));
        const set = async (who, id, yes) => assert.deepEqual(await json(action(who, id, yes ? "PUT" : "DELETE")), { saved: yes });
        const edgeId = (await follows.insertOne(edge(reader,maker))).insertedId;
        await follows.insertOne(edge(peer,maker));
        await connections.insertOne({ requester: friend, recipient: maker, pairKey: pair(friend,maker), status: "accepted" });
        await posts.insertMany([...shared, privatePost, own]);

        assert.equal((await api(-1, root + "saved")).status, 401);
        for (const method of ["GET","PUT","DELETE"]) assert.equal((await action(-1, first, method)).status, 401);
        for (const method of ["GET","PUT"]) {
            assert.equal((await action(3, first, method)).status, 404);
            assert.equal((await action(1, privatePost._id, method)).status, 404);
            assert.equal((await action(1, "bad", method)).status, 404);
        }

        await Promise.all(Array.from({length: 8}, () => set(1, first, true)));
        assert.equal(await saves.countDocuments({ viewer: reader, post: first }), 1);
        assert.deepEqual(await json(action(0,first,"GET")), { saved: false });
        assert.deepEqual(await list(0,"?viewer=" + reader), { items: [], next: null });
        await json(action(2,first,"PUT",{ viewer: String(reader) }));
        await json(action(2,first,"DELETE",{ viewer: String(reader) }));
        assert.deepEqual(await json(action(1,first,"GET")), { saved: true });
        await set(0, privatePost._id, true);
        for (const who of [1,2]) {
            for (const path of [root + "by/" + maker, "/api/v1/feed"]) {
                const firstPage = await json(api(who,path + "?include=likes&saved=me"));
                const lastPage = await json(api(who,path + "?include=likes&saved=me&before=" + firstPage.next +
                    (firstPage.anchor ? "&anchor=" + firstPage.anchor : "")));
                const item = [...firstPage.items,...lastPage.items].find(row => row._id === String(first));
                assert.equal(item.saved, who === 1); assert.deepEqual(item.reaction, { count: 0, liked: false });
            }
        }
        const privateFlag = await json(api(1,root + "by/" + maker + "?saved=" + peer));
        assert.ok(privateFlag.items.every(row => row.saved === undefined));

        for (const post of shared.slice(1)) await set(1,post._id,true);
        await set(1,own._id,true);
        // Force a timestamp tie. The save ID breaks ties independently of the post's creation time.
        await saves.updateMany({ viewer: reader }, { $set: { createdAt: new Date() } });
        const expected = (await saves.find({ viewer: reader }).sort({ _id: -1 }).toArray()).map(row => String(row.post));
        const head = await list(1); assert.equal(head.items.length, 6);
        const tail = await list(1,"?before=" + head.next); assert.equal(tail.next,null);
        assert.deepEqual([...head.items,...tail.items].map(row => row._id),expected);
        for (const row of head.items) assert.deepEqual(Object.keys(row).sort(),
            ["_id","alt","audience","author","caption","createdAt","saved","username"]);
        assert.equal((await api(2,root + "saved?before=" + head.next)).status,400);
        assert.equal((await api(1,root + "saved?before=bad")).status,400);
        assert.equal((await api(1,root + "by/" + maker + "?before=" + head.next)).status,400);

        await connections.insertOne({ requester: maker, recipient: reader, pairKey: pair(maker,reader), status: "blocked", blockedBy: [maker] });
        assert.deepEqual((await list(1)).items.map(row => row._id),[String(own._id)]);
        assert.equal((await action(1,first,"PUT")).status,404);
        await connections.deleteOne({ pairKey: pair(maker,reader) });
        await api(0,"/api/follows/" + edgeId + "?status=approved","DELETE").then(r => assert.equal(r.status,204));
        assert.deepEqual((await list(1)).items.map(row => row._id),[String(own._id)]);
        assert.equal((await list(1,"?before=" + head.next)).items.length,0);
        assert.equal((await api(1,root + first + "/photo")).status,404);
        await set(1,first,false); await set(1,first,false);
        await follows.insertOne(edge(reader,maker));
        assert.deepEqual(await json(action(1,first,"GET")), { saved: false });
        assert.deepEqual(await json(action(1,shared[1]._id,"GET")), { saved: true });
        await posts.updateOne({ _id: shared[1]._id },{ $set: { audience: "self" } });
        assert.ok((await list(1)).items.every(row => row._id !== String(shared[1]._id)));
        await set(2,shared[2]._id,true);
        assert.equal((await api(0,root + shared[2]._id,"DELETE")).status,204);
        assert.equal(await saves.countDocuments({ post: shared[2]._id }),0);
        await set(2,shared[3]._id,true);
        assert.equal((await api(2,"/api/users/me","DELETE",{ password })).status,200);
        assert.equal(await saves.countDocuments({ viewer: peer }),0);
        assert.equal((await api(0,"/api/users/me","DELETE",{ password })).status,200);
        assert.equal(await saves.countDocuments({ author: maker }),0);
        assert.deepEqual((await list(1)).items.map(row => row._id),[String(own._id)]);
    } finally {
        const all = { $in: ids };
        await saves.deleteMany({ viewer: all }); await posts.deleteMany({ author: all });
        await follows.deleteMany({ follower: all }); await connections.deleteMany({ requester: all });
        await db.collection("devicesessions").deleteMany({ userId: all }); await users.deleteMany({ _id: all });
    }
}
module.exports = checkSavedPosts;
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
            await checkSavedPosts({ db: client.db(), request });
            console.log("Saved post checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

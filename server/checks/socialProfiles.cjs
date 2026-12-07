const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

async function checkSocialProfiles({ db, request }) {
    const suffix = randomUUID().slice(0, 8), password = randomUUID();
    const hash = await bcrypt.hash(password, 10);
    const people = ["author", "reader", "friend"].map(name => ({
        _id: new ObjectId(), username: name + suffix, email: name + suffix + "@example.test", password: hash
    }));
    const ids = people.map(person => person._id);
    const [author, reader, friend] = ids.map(String);
    const users = db.collection("users"), links = db.collection("connections"), follows = db.collection("follows");
    await users.insertMany(people);
    try {
        const tokens = await Promise.all(people.map(async person => {
            const login = await request("/api/auth/login", "POST", { email: person.email, password });
            assert.equal(login.status, 200);
            return (await login.json()).token;
        }));
        const call = (actor, path, method = "GET", body) => request(path, method, body, tokens[actor]);
        const base = "/api/social-profiles/";
        const save = body => call(0, base + "me", "PUT", body);
        const read = (actor, owner = author) => call(actor, base + owner);
        async function deny(response) {
            assert.equal(response.status, 404);
            assert.match(response.headers.get("cache-control"), /no-store/);
            assert.deepEqual(await response.json(), { message: "No shared intro available." });
        }
        async function send(from, to) {
            const edge = await call(from, "/api/follows/to/" + ids[to], "PUT");
            assert.equal(edge.status, 201);
            return (await edge.json()).id;
        }
        async function approve(to, id) {
            assert.equal((await call(to, "/api/follows/" + id + "/approve", "PUT")).status, 204);
        }
        assert.equal((await request(base + author, "GET")).status, 401);
        assert.equal((await request(base + "me", "PUT", {})).status, 401);
        assert.deepEqual(await (await call(0, base + "me")).json(), { intro: "", audience: "self", revision: 0 });
        const draft = { intro: "Private sketchbook", audience: "self", revision: 0 };
        for (const invalid of [{ ...draft, audience: "public" }, { ...draft, intro: "x".repeat(241) },
            { intro: "Missing fields" }, { ...draft, revision: -1 }]) {
            assert.equal((await save(invalid)).status, 400);
        }
        assert.equal((await save(draft)).status, 200);
        assert.equal((await (await save(draft)).json()).revision, 1);
        await deny(await read(1));
        const shared = { intro: "Sketching owls this week.", audience: "followers", revision: 1 };
        assert.equal((await save(shared)).status, 200);
        await deny(await read(1));
        await deny(await read(1, new ObjectId()));
        await deny(await read(1, "invalid"));
        await approve(1, await send(0, 1)); // The reverse follow grants no access.
        await deny(await read(1));
        const edge = await send(1, 0);
        await deny(await read(1));
        await approve(0, edge);
        const visible = await read(1);
        assert.match(visible.headers.get("cache-control"), /no-store/);
        assert.deepEqual(await visible.json(), { intro: shared.intro });
        assert.equal((await call(1, "/api/messages/" + author)).status, 403);
        await links.insertOne({ requester: ids[2], recipient: ids[0], pairKey: [author, friend].sort().join("_"), status: "accepted" });
        await deny(await read(2));
        for (const [actor, path] of [[0, "/api/users/me"], [1, "/api/users/discover?q=" + people[0].username],
            [1, "/api/follows?view=following"], [2, "/api/users/search?q=" + people[0].username]]) {
            const response = await call(actor, path);
            assert.equal(response.status, 200);
            assert.doesNotMatch(await response.text(), /socialProfile|Sketching owls/);
        }
        const race = await Promise.all([
            save({ ...draft, revision: 2 }), save({ ...draft, intro: "Second private draft", revision: 2 })
        ]);
        assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
        assert.equal((await save(shared)).status, 409);
        await deny(await read(1));
        assert.equal((await save({ ...shared, revision: 3 })).status, 200);
        assert.equal((await call(0, "/api/follows/" + edge + "?status=approved", "DELETE")).status, 204);
        await deny(await read(1));
        await approve(0, await send(1, 0));
        for (const [blocker, peer] of [[0, reader], [1, author]]) {
            assert.equal((await call(blocker, "/api/safety/blocks/" + peer, "PUT")).status, 204);
            // A durable block must win even if a worker has not yet removed the approved edge.
            await follows.insertOne({ follower: ids[1], target: ids[0], pairKey: [reader, author].sort().join("_"), status: "approved" });
            await deny(await read(1));
            assert.equal((await call(blocker, "/api/safety/blocks/" + peer, "DELETE")).status, 204);
            await deny(await read(1));
            await approve(0, await send(1, 0));
        }
        assert.equal((await save({ ...shared, intro: "", revision: 4 })).status, 200);
        await deny(await read(1));
        assert.equal((await save({ ...shared, revision: 5 })).status, 200);
        assert.equal((await call(0, "/api/users/me", "DELETE", { password })).status, 200);
        await deny(await read(1));
    } finally {
        const members = { $in: ids };
        await follows.deleteMany({ $or: [{ follower: members }, { target: members }] });
        await links.deleteMany({ $or: [{ requester: members }, { recipient: members }] });
        await db.collection("devicesessions").deleteMany({ userId: members });
        await users.deleteMany({ _id: members });
    }
}
module.exports = checkSocialProfiles;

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
            await checkSocialProfiles({ db: client.db(), request });
            console.log("Social profile checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

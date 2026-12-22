const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");

module.exports = async function peopleProfile({ db, request }) {
    const users = db.collection("users"), edges = db.collection("connections"), posts = db.collection("posts");
    const secret = randomUUID(), suffix = secret.slice(0, 6), hash = await bcrypt.hash(secret, 10);
    const members = Array.from({ length: 8 }, (_, index) => ({
        _id: new ObjectId(), username: "Profile" + index + suffix, email: "people" + index + suffix + "@example.test",
        password: hash, profilePicture: "", bio: "Drawing portraits", status: "online", lastSeen: new Date(),
        preferences: { showOnlineStatus: false, showLastSeen: false }, googleSubject: randomUUID(),
        socialProfile: { intro: "Private sketch", audience: "followers", revision: 5 }
    }));
    const [viewer, target, ...rest] = members.map(user => user._id);
    const all = { $in: members.map(row => row._id) };
    const pair = (a, b) => [String(a), String(b)].sort().join("_");
    const link = (requester, recipient, status = "accepted") => ({ requester, recipient, status, pairKey: pair(requester, recipient) });
    const endpoint = id => "/api/users/" + id + "/profile";
    await users.insertMany(members);
    try {
        const tokens = await Promise.all(members.slice(0, 3).map(async user => {
            const login = await request("/api/auth/login", "POST", { email: user.email, password: secret });
            assert.equal(login.status, 200);
            return (await login.json()).token;
        }));
        const api = (who, url, method = "GET") => request(url, method, null, tokens[who]);
        async function read(who = 0, id = target) {
            const r = await api(who, endpoint(id));
            assert.equal(r.status, 200);
            assert.match(r.headers.get("cache-control"), /no-store/);
            const value = await r.json();
            assert.deepEqual(Object.keys(value).sort(), ["bio", "connectionId", "intro", "lastSeen", "mutual", "postCount",
                "profilePicture", "relation", "status", "userId", "username"]);
            assert.doesNotMatch(JSON.stringify(value), /email|password|googleSubject|preferences|revision|Private sketch|@example/);
            return value;
        }
        async function unavailable(who, id) {
            const r = await api(who, endpoint(id));
            assert.equal(r.status, 404);
            assert.deepEqual(await r.json(), { message: "Profile unavailable." });
        }
        assert.equal((await api(-1, endpoint(target))).status, 401);
        for (const id of ["bad", new ObjectId(), viewer]) await unavailable(0, id);
        const edit = body => request("/api/users/me", "PUT", body, tokens[0]);
        const preferences = body => request("/api/users/me/settings", "PUT", body, tokens[0]);
        assert.equal((await edit({ bio: "x".repeat(241) })).status, 400);
        assert.equal((await edit({ bio: "x".repeat(240), bioAudience: "self" })).status, 200);
        const privateView = await read(1, viewer);
        assert.equal(privateView.bio, "");
        assert.equal(privateView.intro, "");
        assert.equal((await (await api(0, endpoint("me"))).json()).intro.length, 240);
        assert.equal((await edit({ bio: "visible", bioAudience: "everyone" })).status, 200);
        assert.equal((await read(1, viewer)).bio, "visible");
        assert.equal((await edit({ bio: "", bioAudience: "everyone" })).status, 200);
        assert.equal((await (await api(0, endpoint("me"))).json()).intro, "");
        assert.equal((await preferences({ notificationVolume: "max" })).status, 400);
        assert.equal((await (await preferences({ notificationVolume: "high" })).json()).preferences.notificationVolume, "high");
        const first = await read();
        assert.equal(first.relation, "none"); assert.equal(first.connectionId, null);
        assert.equal(first.intro, ""); assert.equal(first.status, null); assert.equal(first.lastSeen, null);
        assert.deepEqual(first.mutual, { count: 0, preview: [] });

        await edges.insertMany(rest.flatMap((peer, i) => [
            i % 2 ? link(viewer, peer) : link(peer, viewer),
            i === 4 ? link(target, peer, "pending") : i === 5 ? link(peer, target, "blocked") :
                i % 2 ? link(peer, target) : link(target, peer)
        ]));
        await posts.insertMany(["everyone", "self", "followers", "everyone"].map((audience, slot) => ({
            author: target, requestId: randomUUID(), hour: 1, slot, audience, deleted: slot === 3, createdAt: new Date()
        })));
        await users.updateOne({ _id: target }, { $set: { "socialProfile.audience": "everyone", "socialProfile.intro": "New sketch",
            "preferences.showOnlineStatus": true, "preferences.showLastSeen": true, status: "online" } });
        const visible = await read();
        assert.equal(visible.postCount, 1); assert.equal(visible.intro, "New sketch"); assert.equal(visible.status, "online");
        assert.equal(visible.lastSeen, members[1].lastSeen.toISOString());
        assert.deepEqual(visible.mutual, { count: 4, preview: members.slice(2, 5).map(m => ({ username: m.username, profilePicture: "" })) });
        assert.equal((await api(0, "/api/messages/" + target)).status, 403);
        assert.equal((await (await api(0, "/api/v1/posts/by/" + target)).json()).items.length, 1);

        const ask = async () => {
            const r = await api(0, "/api/connections/request/" + target, "POST");
            assert.equal(r.status, 201);
            return "/api/connections/" + (await r.json()).connection.id;
        };
        const pending = await ask();
        assert.equal((await read()).relation, "request_sent");
        assert.equal((await read(1, viewer)).relation, "request_received");
        assert.equal((await api(1, pending + "?status=pending", "DELETE")).status, 404);
        assert.equal((await api(2, pending + "?status=pending", "DELETE")).status, 404);
        assert.equal((await api(0, pending + "?status=accepted", "DELETE")).status, 404);
        assert.equal((await api(0, pending + "?status=pending", "DELETE")).status, 200);
        assert.equal((await read()).relation, "none");
        const rejected = await ask();
        assert.equal((await api(1, rejected + "/reject", "PUT")).status, 200);
        const accepted = await ask();
        assert.equal((await api(1, accepted + "/accept", "PUT")).status, 200);
        assert.equal((await api(0, accepted + "?status=pending", "DELETE")).status, 404);
        assert.equal((await read()).relation, "connected");
        assert.equal((await api(0, "/api/messages/" + target)).status, 200);
        assert.equal((await api(0, accepted + "?status=accepted", "DELETE")).status, 200);
        assert.equal((await read()).relation, "none");

        for (const [who, peer] of [[0, target], [1, viewer]]) {
            const block = "/api/safety/blocks/" + peer;
            assert.equal((await api(who, block, "PUT")).status, 204);
            await unavailable(0, target); await unavailable(1, viewer);
            for (const route of ["discover", "search"]) {
                const results = await api(0, "/api/users/" + route + "?q=" + members[1].username);
                assert.deepEqual((await results.json()).users, []);
            }
            assert.equal((await api(0, "/api/v1/posts/by/" + target)).status, 404);
            assert.equal((await api(who, block, "DELETE")).status, 204);
            assert.equal((await read()).relation, "none");
        }
    } finally {
        await edges.deleteMany({ requester: all });
        await posts.deleteMany({ author: all });
        await db.collection("devicesessions").deleteMany({ userId: all });
        await users.deleteMany({ _id: all });
    }
};

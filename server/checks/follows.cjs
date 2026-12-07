const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");

module.exports = async function checkFollows({ db, request }) {
    const users = db.collection("users"), follows = db.collection("follows"), links = db.collection("connections");
    const password = randomBytes(16).toString("hex"), hash = await bcrypt.hash(password, 10);
    const accounts = Array.from({ length: 28 }, (_, i) => ({ username: "FollowTest" + i,
        email: "follow" + i + "@example.test", password: hash }));
    const { insertedIds: ids } = await users.insertMany(accounts);
    const all = { $in: Object.values(ids) };
    const pair = (a,b) => [String(ids[a]), String(ids[b])].sort().join("_");
    try {
        const tokens = await Promise.all(accounts.slice(0,3).map(async account => {
            const result = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(result.status, 200);
            return (await result.json()).token;
        }));
        const api = (actor, path, method = "GET") => request("/api/follows" + path, method, null, tokens[actor]);
        const send = (a,b) => api(a, "/to/" + ids[b], "PUT");
        const approve = (actor,id) => api(actor, "/" + id + "/approve", "PUT");
        const remove = (actor,id,status) => api(actor, "/" + id + "?status=" + status, "DELETE");
        const block = (a,b,method) => request("/api/safety/blocks/" + ids[b], method, null, tokens[a]);
        async function list(actor, view, before) {
            const r = await api(actor, "?view=" + view + (before ? "&before=" + before : ""));
            assert.equal(r.status, 200); assert.match(r.headers.get("cache-control"), /no-store/);
            return r.json();
        }
        async function find(actor, peer) {
            const r = await request("/api/users/discover?q=" + accounts[peer].username, "GET", null, tokens[actor]);
            assert.match(r.headers.get("cache-control"), /no-store/);
            return (await r.json()).users.find(user => user.userId === String(ids[peer]));
        }
        assert.equal((await api(7,"?view=requests")).status, 401);
        assert.equal((await send(0,0)).status, 400);
        assert.equal((await api(0,"?view=bogus")).status, 400);
        assert.equal((await api(0,"?view=sent&before=invalid")).status, 400);
        const raced = await Promise.all([send(0,1),send(0,1)]);
        assert.deepEqual(raced.map(r=>r.status).sort(), [200,201]);
        const edge = (await raced[0].json()).id;
        assert.equal((await raced[1].json()).id, edge);
        assert.equal((await send(1,0)).status, 201);
        assert.equal((await find(0,1)).followStatus, "pending");
        assert.equal((await approve(0,edge)).status, 404);
        assert.equal((await approve(2,edge)).status, 404);
        assert.equal((await remove(2,edge,"pending")).status, 204);
        assert.equal((await list(1,"requests")).items[0].id, edge);
        assert.deepEqual((await list(2,"requests")).items, []);
        assert.equal((await approve(1,edge)).status, 204);
        assert.equal((await approve(1,edge)).status, 204);
        assert.equal((await remove(0,edge,"pending")).status, 409);
        const approved = (await list(0,"following")).items[0];
        assert.deepEqual(Object.keys(approved).sort(), ["id","profilePicture","status","userId","username"]);
        assert.equal(approved.id, edge); assert.equal(approved.status, "approved");
        assert.equal((await list(0,"requests")).items.length, 1);
        const discovery = await find(0,1);
        assert.equal(discovery.relation, "none"); assert.equal(discovery.followStatus, "approved");
        assert.equal((await request("/api/messages/" + ids[1], "GET", null, tokens[0])).status, 403);
        assert.equal(await links.countDocuments({ pairKey: pair(0,1) }), 0);
        assert.equal((await remove(1,edge,"approved")).status, 204);
        const replacement = (await (await send(0,1)).json()).id;
        assert.notEqual(edge,replacement);
        assert.equal((await approve(1,edge)).status, 404);
        assert.equal((await remove(1,edge,"approved")).status, 204);
        assert.equal((await list(1,"requests")).items[0].id, replacement);
        await approve(1,replacement);
        await Promise.all([block(0,1,"PUT"),block(1,0,"PUT")]);
        assert.equal(await follows.countDocuments({ pairKey: pair(0,1) }),0);
        assert.equal((await send(1,0)).status,404);
        await block(0,1,"DELETE"); assert.equal((await send(0,1)).status,404);
        // Simulate a stopped worker between the durable block and its follow cleanup.
        await follows.insertOne({ follower:ids[0],target:ids[1],pairKey:pair(0,1),status:"approved" });
        assert.deepEqual((await list(1,"followers")).items, []);
        assert.deepEqual((await list(0,"following")).items, []);
        await block(1,0,"DELETE");
        assert.equal((await find(0,1)).followStatus,"none");
        assert.equal(await follows.countDocuments({ pairKey:pair(0,1) }),0);

        const fixture = i => ({ follower:ids[i],target:ids[0],pairKey:pair(i,0),status:"pending" });
        await follows.insertMany(Array.from({length:22},(_,n)=>fixture(n+3)));
        const first = await list(0,"requests"); assert.equal(first.items.length,20); assert.ok(first.next);
        await follows.insertOne(fixture(25));
        const second = await list(0,"requests",first.next);
        assert.equal(second.items.length,2); assert.equal(second.next,null);
        assert.equal(new Set([...first.items,...second.items].map(r=>r.id)).size,22);
        // The fixed-window budget applies across parallel requests, including requests later canceled.
        const burst = await Promise.all(Array.from({length:12},(_,i)=>send(2,i+3)));
        assert.equal(burst.filter(r=>r.status===201).length,10);
        assert.equal(burst.filter(r=>r.status===429).length,2);
        const retryTarget = burst.findIndex(r=>r.status===201)+3;
        assert.equal((await send(2,retryTarget)).status,200);
        assert.ok(burst.find(r=>r.status===429).headers.get("retry-after"));

        const concurrent = await send(0,1); const pending = (await concurrent.json()).id;
        await Promise.all([approve(1,pending),block(1,0,"PUT")]);
        await block(1,0,"DELETE");
        assert.deepEqual((await list(0,"following")).items,[]);
        assert.deepEqual((await list(0,"sent")).items,[]);
        // An independent chat connection survives unfollow.
        await links.insertOne({ requester:ids[0],recipient:ids[1],pairKey:pair(0,1),status:"accepted" });
        const newEdge = (await (await send(0,1)).json()).id;
        await approve(1,newEdge); await remove(0,newEdge,"approved");
        assert.equal((await request("/api/messages/" + ids[1], "GET", null, tokens[0])).status,200);
        await send(1,0);
        assert.equal((await request("/api/users/me","DELETE",{password},tokens[0])).status,200);
        assert.equal(await follows.countDocuments({$or:[{follower:ids[0]},{target:ids[0]}]}),0);
        assert.deepEqual((await list(1,"sent")).items,[]);
        assert.equal((await send(1,0)).status,404);
    } finally {
        await follows.deleteMany({$or:[{follower:all},{target:all}]});
        await links.deleteMany({$or:[{requester:all},{recipient:all}]});
        await db.collection("devicesessions").deleteMany({userId:all}); await users.deleteMany({_id:all});
    }
};

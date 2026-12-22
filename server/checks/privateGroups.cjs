const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { ObjectId } = require("mongodb");
const { randomBytes } = require("node:crypto");

module.exports = async function checkGroups({ request, db }) {
    const password = randomBytes(18).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const users = db.collection("users"), groups = db.collection("privategroups"), links = db.collection("connections");
    const accounts = Array.from({ length: 15 }, (_, i) => ({
        username: "GroupUser" + i, email: "group" + i + "@example.test", password: hash
    }));
    const { insertedIds: ids } = await users.insertMany(accounts);
    const scope = { $in: Object.values(ids) };
    const tokens = [];
    const api = (who, method, path = "", body) => request("/api/groups" + path, method, body, tokens[who]);
    const connect = who => links.insertOne({ requester: ids[0], recipient: ids[who], status: "accepted",
        pairKey: [ids[0], ids[who]].map(String).sort().join("_") });
    try {
        for (const user of accounts.slice(0, 3)) {
            const response = await request("/api/auth/login", "POST", { email: user.email, password });
            assert.equal(response.status, 200);
            tokens.push((await response.json()).token);
        }
        assert.equal((await api(99, "GET")).status, 401);
        assert.equal((await api(0, "POST", "", { name: " " })).status, 400);
        const created = await Promise.all([0, 1, 2].map(() => api(0, "POST", "", { name: "Club" })));
        assert.deepEqual(created.map(r => r.status).sort(), [200, 200, 201]);
        const path = "/" + (await created[0].json()).id;
        const view = async who => (await api(who, "GET", path)).json();
        const invite = (peer, who = 0) => api(who, "PUT", path + "/invitations/" + ids[peer]);
        assert.equal((await api(2, "GET", path)).status, 404);
        assert.equal((await api(2, "DELETE", path)).status, 404);
        assert.equal((await invite(1)).status, 404);
        const link = await connect(1);
        for (const r of await Promise.all([invite(1), invite(1)])) assert.equal(r.status, 204);
        const create = invitees => api(0, "POST", "", { name: "Study group", invitees });
        assert.equal((await create([String(ids[0])])).status, 400);
        assert.equal((await create([String(ids[1]), String(ids[1])])).status, 400);
        assert.equal((await create([String(ids[1]), String(ids[2])])).status, 409);
        assert.equal((await create(Array.from({ length: 12 }, (_, i) => String(ids[i + 1])))).status, 400);
        assert.equal(await groups.countDocuments({ name: "Study group" }), 0);
        const extra = await connect(2);
        const multi = await create([String(ids[1]), String(ids[2])]);
        assert.equal(multi.status, 201);
        const createdPath = "/" + (await multi.json()).id;
        assert.equal((await create([])).status, 409);
        assert.deepEqual((await (await api(0, "GET", createdPath)).json()).seats.map(s => s.status), ["invited", "invited"]);
        for (const who of [1, 2]) {
            assert.equal((await (await api(who, "GET", createdPath)).json()).role, "invited");
            assert.equal((await api(who, "GET", createdPath + "/messages")).status, 404);
        }
        assert.equal((await api(0, "DELETE", createdPath)).status, 204);
        await links.deleteOne({ _id: extra.insertedId });
        const roster = (await view(0)).seats;
        assert.equal(roster.length, 1); assert.equal(roster[0].status, "invited");
        const guest = await view(1);
        assert.equal(guest.role, "invited"); assert.equal(guest.seats, undefined);
        const seat = path + "/seats/" + guest.seatId;
        assert.equal((await api(2, "PUT", seat + "/join")).status, 404);
        assert.equal((await api(2, "DELETE", seat)).status, 404);
        assert.equal((await invite(2, 1)).status, 404);
        for (const r of await Promise.all([api(1, "PUT", seat + "/join"), api(1, "PUT", seat + "/join")])) assert.equal(r.status, 204);
        assert.equal((await view(1)).role, "member");
        assert.equal((await api(1, "DELETE", path)).status, 404);
        assert.equal((await api(0, "DELETE", seat)).status, 204);
        assert.equal((await api(1, "GET", path)).status, 404);
        await invite(1);
        assert.equal((await api(1, "PUT", seat + "/join")).status, 404);
        assert.equal((await view(1)).role, "invited");
        assert.equal((await request("/api/connections/" + link.insertedId, "DELETE", null, tokens[1])).status, 200);
        assert.equal((await api(1, "GET", path)).status, 404);
        await connect(1);
        assert.equal((await api(1, "GET", path)).status, 404);
        await invite(1);
        assert.equal((await request("/api/safety/blocks/" + ids[0], "PUT", null, tokens[1])).status, 204);
        assert.equal((await api(1, "GET", path)).status, 404);
        assert.equal((await invite(1)).status, 404);
        assert.equal((await view(0)).seats.length, 0);
        assert.equal((await request("/api/safety/blocks/" + ids[0], "DELETE", null, tokens[1])).status, 204);
        assert.equal((await api(1, "GET", path)).status, 404);
        // Thirteen eligible peers compete for eleven places in one document.
        const peers = Array.from({ length: 13 }, (_, i) => i + 2);
        await Promise.all(peers.map(connect));
        const results = await Promise.all(peers.map(i => invite(i)));
        assert.equal(results.filter(r => r.status === 204).length, 11);
        assert.equal(results.filter(r => r.status === 409).length, 2);
        assert.equal((await view(0)).seats.length, 11);
        const owned = await Promise.all(Array.from({ length: 9 }, (_, i) => api(0, "POST", "", { name: "Side " + i })));
        assert.equal(owned.filter(r => r.status === 201).length, 7);
        assert.equal(owned.filter(r => r.status === 429).length, 2);
        assert.equal((await api(0, "GET", "?before=invalid")).status, 400);
        const list = await api(0, "GET");
        assert.match(list.headers.get("cache-control"), /no-store/);
        assert.equal((await list.json()).groups.length, 8);
        // Fill a second page with groups owned by this viewer's connections.
        const liveLinks = await links.find({ requester: ids[0], status: "accepted" }).toArray();
        await groups.insertMany(liveLinks.flatMap(link => [0, 1].map(slot => ({ owner: link.recipient,
            name: "Extra " + slot, slot, seats: [{ _id: new ObjectId(), user: ids[0], connection: link._id, joinedAt: null }] }))));
        const firstPage = await (await api(0, "GET")).json();
        assert.equal(firstPage.groups.length, 20);
        const lastPage = await (await api(0, "GET", "?before=" + firstPage.next)).json();
        assert.equal(lastPage.next, null);
        assert.equal(new Set([...firstPage.groups, ...lastPage.groups].map(g => g.id)).size, 34);
        const owner = await view(0);
        const peer2 = owner.seats.find(s => s.userId === String(ids[2]));
        if (!peer2) {
            await api(0, "DELETE", path + "/seats/" + owner.seats[0].id);
            assert.equal((await invite(2)).status, 204);
        }
        const member = await view(2);
        assert.equal((await api(2, "PUT", path + "/seats/" + member.seatId + "/join")).status, 204);
        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[2])).status, 200);
        assert.ok(!(await view(0)).seats.some(s => s.userId === String(ids[2])));
        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[0])).status, 200);
        assert.equal(await groups.countDocuments({ owner: ids[0] }), 0);
    } finally {
        await groups.deleteMany({ owner: scope });
        await links.deleteMany({ requester: scope });
        await db.collection("devicesessions").deleteMany({ userId: scope });
        await users.deleteMany({ _id: scope });
    }
};

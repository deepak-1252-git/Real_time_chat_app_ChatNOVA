const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");
const wave = require("./fixtures/voice.cjs");

module.exports = async ({ request, db, baseURL, origin, connect }) => {
    const password = randomBytes(16).toString("hex");
    const hash = await bcrypt.hash(password, 6);
    const accounts = ["GroupPhoto", "Listener", "Visitor"].map(username =>
        ({ username, email: username + "@example.test", password: hash }));
    const { insertedIds: ids } = await db.collection("users").insertMany(accounts);
    const scope = { $in: Object.values(ids) };
    const key = () => Date.now() + "." + randomUUID();
    let socket;
    try {
        const tokens = await Promise.all(accounts.map(async u =>
            (await (await request("/api/auth/login", "POST", { email: u.email, password })).json()).token));
        await db.collection("connections").insertOne({ requester: ids[0], recipient: ids[1], status: "accepted",
            pairKey: [ids[0], ids[1]].map(String).sort().join("_") });
        const call = (n, path, data, verb = data ? "POST" : "GET") => request("/api/groups" + path, verb, data, tokens[n]);
        const group = (await (await call(0, "", { name: "Media", invitees: [String(ids[1])] })).json()).id;
        const root = "/" + group, messages = root + "/messages";
        const membership = (await (await call(1, root)).json()).seatId;
        const seat = root + "/seats/" + membership;
        const roster = n => call(n, root + "/members");
        const voice = wave();
        const send = (id, body = voice) => fetch(baseURL + "/api/groups" + messages + "/attachments/voice/" + group + "/" + id,
            { method: "POST", headers: { Origin: origin, Authorization: "Bearer " + tokens[0], "Content-Type": "audio/wav" }, body });
        const first = await send(key());
        assert.equal(first.status, 201);
        const early = (await first.json()).id;
        const get = (who, id) => call(who, messages + "/" + id + "/attachment");
        assert.equal((await roster(1)).status, 404);
        assert.equal((await get(1, early)).status, 404);
        assert.equal((await call(1, seat + "/join", null, "PUT")).status, 204);
        assert.equal((await get(1, early)).status, 404);
        const transparent = await require("sharp")({ create: {
            width: 80, height: 80, channels: 4, background: "#22ff0080" } }).png().toBuffer();
        const sticker = await fetch(baseURL + "/api/groups" + messages + "/attachments/photo/" + group + "/" + key() + "?sticker=1", {
            method: "POST", headers: { Origin: origin, Authorization: "Bearer " + tokens[0], "Content-Type": "image/png" },
            body: transparent
        });
        assert.equal(sticker.status, 201);
        const stickerId = (await sticker.json()).id;
        assert.equal((await get(1, stickerId)).headers.get("content-type"), "image/png");
        assert.equal((await get(2, stickerId)).status, 404);
        await db.collection("grouptexts").deleteOne({ _id: new ObjectId(stickerId) });
        socket = await connect(tokens[0]);
        await db.collection("users").updateOne({ _id: ids[0] }, { $set: { "preferences.showOnlineStatus": false } });
        const members = (await (await roster(1)).json()).members;
        assert.equal(members.length, 2);
        assert.equal(members.find(m => m.owner).online, false);
        assert.equal((await call(1, root + "/mute", { muted: true, membership }, "PUT")).status, 204);
        assert.equal((await (await roster(1)).json()).muted, true);
        assert.equal((await (await roster(0)).json()).muted, false);
        assert.equal((await send(key(), Buffer.from("bad"))).status, 422);
        const retryKey = key();
        const sent = await send(retryKey);
        assert.equal(sent.status, 201);
        const id = (await sent.json()).id;
        assert.equal((await send(retryKey)).status, 200);
        assert.equal((await send(retryKey, wave(8000))).status, 409);
        assert.equal((await get(2, id)).status, 404);
        const ownerSeat = new ObjectId(group);
        const restored = { _id: new ObjectId(), user: ids[2], connection: new ObjectId(), joinedAt: new Date() };
        await db.collection("connections").insertOne({ _id: restored.connection, requester: ids[0], recipient: ids[2],
            pairKey: [ids[0], ids[2]].map(String).sort().join("_"), status: "accepted" });
        await db.collection("privategroups").updateOne({ _id: ownerSeat }, { $push: { seats: restored } });
        assert.equal((await get(2, id)).status, 404);
        await db.collection("connections").insertOne({ requester: ids[2], recipient: ids[1],
            pairKey: [ids[2], ids[1]].map(String).sort().join("_"), status: "blocked", blockedBy: [ids[1]] });
        assert.equal((await (await roster(1)).json()).members.some(m => m.username === "Visitor"), false);
        const hidden = await call(2, messages, { text: "hidden", membership: String(restored._id), clientMessageId: key() });
        assert.equal(hidden.status, 201);
        assert.equal((await (await call(1, messages)).json()).messages.some(m => m.text === "hidden"), false);
        assert.deepEqual(Buffer.from(await (await get(1, id)).arrayBuffer()), voice);
        const read = async () => (await (await call(1, messages)).json()).messages;
        const react = (emoji, member = membership) => call(1, messages + "/" + id + "/reaction", { membership: member, emoji }, "PUT");
        assert.equal((await react("👍", group)).status, 404);
        assert.equal((await react("other")).status, 400);
        for (const emoji of ["👍", "👍", "🔥"]) assert.equal((await react(emoji)).status, 204);
        const row = (await read())[0];
        assert.equal(row.voiceMs, 1000);
        assert.equal(row.voiceData, undefined);
        assert.deepEqual(row.reactions, [{ emoji: "🔥", mine: true }]);
        assert.equal((await react(null)).status, 204);
        assert.deepEqual((await read())[0].reactions, []);
        const report = await call(1, messages + "/" + id + "/reports", { reason: "spam", membership });
        assert.equal(report.status, 201);
        const remove = who => call(who, messages + "/delete", { membership: who ? membership : group, ids: [id] });
        assert.equal((await remove(1)).status, 404);
        assert.equal((await remove(0)).status, 204);
        assert.equal((await get(1, id)).status, 404);
        assert.equal((await react("🔥")).status, 404);
        assert.equal((await send(retryKey)).status, 409);
        assert.deepEqual(await read(), []);
        const stored = await db.collection("grouptexts").findOne({ _id: new ObjectId(id) });
        assert.equal(stored.text, undefined);
        assert.equal(stored.voiceData, undefined);
        const later = (await (await send(key())).json()).id;
        assert.equal((await call(1, seat, null, "DELETE")).status, 204);
        assert.equal((await get(1, later)).status, 404);
        assert.equal((await call(1, root + "/mute", { muted: false, membership }, "PUT")).status, 404);
        await db.collection("grouptexts").updateOne({ _id: new ObjectId(later) }, { $set: { createdAt: new Date(0) } });
        assert.equal((await get(0, later)).status, 404);
        await call(0, root, null, "DELETE");
    } finally {
        socket?.disconnect();
        for (const [name, field] of Object.entries({ privategroups: "owner", grouptexts: "owner", grouptextwindows: "user",
            messagereports: "reporter", devicesessions: "userId", connections: "requester", users: "_id" })) {
            await db.collection(name).deleteMany({ [field]: scope });
        }
    }
};

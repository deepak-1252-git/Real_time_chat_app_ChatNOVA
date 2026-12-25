const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

module.exports = async function phaseThree(t, { db, request, connect }) {
    const password = randomBytes(18).toString("hex");
    const hash = await bcrypt.hash(password, 5);
    const people = ["Owner", "Guest", "Later", "Hidden"].map(n => ({
        _id: new ObjectId(), username: "Nova" + n, email: "nova" + n + "@example.test",
        password: hash, emailVerifiedAt: new Date()
    }));
    const ids = people.map(p => p._id);
    const scope = { $in: ids };
    const tokens = [];
    const post = new ObjectId();
    const key = () => Date.now() + "." + randomUUID();
    const api = (who, path, data, method = data ? "POST" : "GET") => request("/api/" + path, method, data, tokens[who]);
    const group = new ObjectId(), seat = new ObjectId(), later = new ObjectId();
    const path = "groups/" + group;
    const text = (who, body) => api(who, path + "/messages", {
        clientMessageId: key(), membership: String([group, seat, later][who]), ...body
    });
    let socket;
    try {
        await db.collection("users").insertMany(people);
        for (const person of people.slice(0, 3)) {
            const login = await request("/api/auth/login", "POST", { email: person.email, password });
            assert.equal(login.status, 200);
            tokens.push((await login.json()).token);
        }
        const links = [1, 2, 3].map(n => ({ _id: new ObjectId(), requester: ids[0], recipient: ids[n],
            status: n === 3 ? "blocked" : "accepted", pairKey: [ids[0], ids[n]].map(String).sort().join("_") }));
        await db.collection("connections").insertMany(links);
        const now = new Date();
        await db.collection("privategroups").insertOne({ _id: group, owner: ids[0], name: "Nova", slot: 0,
            seats: [{ _id: seat, user: ids[1], connection: links[0]._id, joinedAt: now }] });
        await t.test("direct reply, allowlist, changed retry, expired and different peer", async () => {
            socket = await connect(tokens[0]);
            const send = body => socket.timeout(3000).emitWithAck("sendMessageWithAck", {
                clientMessageId: key(), ownerId: String(ids[0]), receiverId: String(ids[1]), ...body
            });
            const parent = (await send({ message: "Start" })).message._id;
            const packet = { stickerId: "wave", replyTo: parent, clientMessageId: key() };
            const reply = await send(packet);
            assert.equal(reply.message.replyTo, parent);
            assert.equal(reply.message.message, "Sticker");
            assert.equal((await send(packet)).message._id, reply.message._id);
            assert.equal((await send({ ...packet, stickerId: "love" })).code, "conflict");
            assert.equal((await send({ ...packet, receiverId: String(ids[2]), clientMessageId: key() })).code, "invalid");
            assert.equal((await send({ stickerId: "invalid" })).code, "invalid");
            const history = await (await api(1, "messages/" + ids[0])).json();
            assert.equal(history.messages.at(-1).stickerId, "wave");
            await db.collection("messages").updateOne({ _id: new ObjectId(parent) }, { $set: { createdAt: new Date(0) } });
            assert.equal((await send({ ...packet, clientMessageId: key() })).code, "invalid");
        });
        await t.test("group replies respect the original audience, deletion and replay", async () => {
            const first = await text(0, { text: "Early" });
            assert.equal(first.status, 201);
            const replyTo = (await first.json()).id;
            await db.collection("privategroups").updateOne({ _id: group }, { $push: {
                seats: { _id: later, user: ids[2], connection: links[1]._id, joinedAt: new Date() }
            } });
            const body = { replyTo, stickerId: "love", clientMessageId: key() };
            assert.equal((await text(2, body)).status, 400);
            assert.equal((await text(1, body)).status, 201);
            assert.equal((await text(1, body)).status, 200);
            assert.equal((await text(1, { ...body, stickerId: "cry" })).status, 409);
            assert.equal((await text(1, { stickerId: "unknown" })).status, 400);
            const history = async who => (await (await api(who, path + "/messages")).json()).messages;
            assert.equal((await history(2))[0].replyTo, null);
            assert.equal((await history(1)).at(-1).replyTo, replyTo);
            assert.equal((await api(0, path + "/messages/delete", { membership: String(group), ids: [replyTo] })).status, 204);
            assert.equal((await history(1))[0].replyTo, null);
            assert.equal((await text(1, { text: "late", replyTo })).status, 400);
        });
        await t.test("rename requires owner and respects per-owner uniqueness", async () => {
            const rename = (who, name) => api(who, path, { name }, "PATCH");
            assert.equal((await rename(1, "Guests")).status, 404);
            assert.equal((await rename(0, " ")).status, 400);
            assert.equal((await api(0, "groups", { name: "Taken" })).status, 201);
            assert.equal((await rename(0, "Taken")).status, 409);
            assert.equal((await rename(0, "Updated")).status, 204);
            assert.equal((await (await api(1, path)).json()).name, "Updated");
        });
        await t.test("legacy group icon is re-encoded, readable by members and removed by the owner", async () => {
            const raw = await require("sharp")({ create: {
                width: 128, height: 128, channels: 3, background: "#0c7760"
            } }).jpeg().toBuffer();
            const icon = { jpeg: raw.toString("base64") };
            assert.equal((await api(1, path, { icon }, "PATCH")).status, 404);
            assert.equal((await api(0, path, { icon: { jpeg: "wrong" } }, "PATCH")).status, 422);
            assert.equal((await api(0, path, { icon }, "PATCH")).status, 204);
            const detail = await (await api(1, path)).json();
            const file = path + "/icon/" + detail.icon;
            const read = await api(1, file);
            assert.equal(read.status, 200);
            assert.equal(read.headers.get("content-type"), "image/jpeg");
            assert.equal((await require("sharp")(Buffer.from(await read.arrayBuffer())).metadata()).width, 256);
            assert.equal((await api(0, path, { icon: null }, "PATCH")).status, 204);
            assert.equal((await api(1, file)).status, 404);
        });
        await t.test("comment suggestions hide sender, blocked, muted and inaccessible accounts", async () => {
            await db.collection("posts").insertOne({ _id: post, author: ids[1], audience: "everyone", deleted: false, commentsEnabled: true });
            const route = "v1/posts/" + post + "/comments/mention-suggestions?q=";
            const list = async () => (await (await api(0, route + "Nova")).json()).usernames;
            assert.deepEqual(await list(), ["NovaGuest", "NovaLater"]);
            await db.collection("notificationmutes").insertOne({ recipient: ids[2], actor: ids[1] });
            assert.deepEqual(await list(), ["NovaGuest"]);
            assert.equal((await api(0, route + "%20")).status, 400);
            await db.collection("posts").updateOne({ _id: post }, { $set: { audience: "connections" } });
            assert.equal((await api(0, route)).status, 404);
        });
    } finally {
        socket?.disconnect();
        for (const [table, filter] of Object.entries({ users: { _id: scope }, connections: { requester: scope },
            privategroups: { owner: scope }, grouptexts: { owner: scope }, messages: { sender: scope },
            notificationmutes: { recipient: scope }, posts: { _id: post }, devicesessions: { userId: scope } })) {
            await db.collection(table).deleteMany(filter);
        }
    }
};

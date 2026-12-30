const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

module.exports = async function checkGroupTexts({ db, request, connect }) {
    const users = db.collection("users"), groups = db.collection("privategroups");
    const links = db.collection("connections"), texts = db.collection("grouptexts");
    const password = randomBytes(20).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const people = ["Owner", "Reader", "Writer", "Other"].map(n => ({
        username: "Text" + n, email: "text" + n + "@example.test", password: hash
    }));
    const { insertedIds: ids } = await users.insertMany(people);
    const scope = { $in: Object.values(ids) };
    const tokens = [], seats = [];
    const key = () => Date.now() + "." + randomUUID();
    const api = (n, path, method = "GET", body) => request("/api/groups" + path, method, body, tokens[n]);
    let group;
    const thread = () => "/" + group;
    const send = (n, text, id = key(), membership = seats[n]) => api(n, thread() + "/messages", "POST", { text, clientMessageId: id, membership });
    const history = (n, cursor) => api(n, thread() + "/messages" + (cursor ? "?before=" + cursor : ""));
    const page = async (n, cursor) => {
        const res = await history(n, cursor); assert.equal(res.status, 200);
        assert.match(res.headers.get("cache-control"), /no-store/);
        return res.json();
    };
    const content = async n => (await page(n)).messages.map(r => r.text);
    const read = (n, messageId, membership = seats[n]) => api(n, thread() + "/messages/read", "PUT", { messageId, membership });
    async function summary(n) {
        const res = await api(n, "/inbox");
        assert.equal(res.status, 200);
        assert.match(res.headers.get("cache-control"), /no-store/);
        return (await res.json()).groups.find(item => item.id === group);
    }
    function nextEvent(socket, name) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Missing " + name)), 3000);
            socket.once(name, (...args) => { clearTimeout(timer); resolve(args); });
        });
    }
    async function invite(n) {
        assert.equal((await api(0, thread() + "/invitations/" + ids[n], "PUT")).status, 204);
        seats[n] = (await (await api(n, thread())).json()).seatId;
    }
    const join = n => api(n, thread() + "/seats/" + seats[n] + "/join", "PUT");
    try {
        for (const person of people) {
            const login = await request("/api/auth/login", "POST", { email: person.email, password });
            assert.equal(login.status, 200);
            tokens.push((await login.json()).token);
        }
        for (const n of [1, 2]) await links.insertOne({ requester: ids[0], recipient: ids[n], status: "accepted",
            pairKey: [ids[0], ids[n]].map(String).sort().join("_") });
        group = (await (await api(0, "", "POST", { name: "Text circle" })).json()).id;
        seats[0] = group;
        assert.equal((await history(99)).status, 401);
        assert.equal((await history(3)).status, 404);
        assert.equal((await send(3, "no", key(), group)).status, 404);
        assert.equal((await api(99, "/inbox")).status, 401);
        assert.equal((await api(0, "/inbox?before=bad")).status, 400);
        assert.equal(await summary(3), undefined);
        assert.equal((await api(0, "/inbox?ids=bad")).status, 400);
        assert.equal((await api(0, "/inbox?ids=" + Array(21).fill(group).join(","))).status, 400);
        const targeted = "/inbox?ids=" + group + "," + new ObjectId();
        assert.deepEqual((await (await api(3, targeted)).json()).groups, []);
        assert.equal((await (await api(0, targeted)).json()).groups[0].id, group);
        await invite(1);
        assert.equal((await history(1)).status, 404);
        assert.equal((await send(1, "before joining")).status, 404);
        assert.equal((await send(0, "before membership")).status, 201);
        assert.equal((await summary(1)).last, null);
        assert.equal((await summary(1)).role, "invited");
        const early = (await page(0)).messages[0].id;
        assert.equal((await read(1, early)).status, 404);
        assert.equal((await join(1)).status, 204);
        assert.equal((await summary(1)).unread, 0);
        assert.equal((await read(1, early)).status, 409);
        assert.deepEqual(await content(1), []);
        await invite(2); await join(2);
        assert.equal((await send(1, " ")).status, 400);
        assert.equal((await send(1, "x".repeat(4001))).status, 400);
        assert.equal((await send(1, "text", "old")).status, 400);
        const id = key();
        const reader = await connect(tokens[2]), owner = await connect(tokens[0]);
        assert.ok(reader && owner);
        const hints = [];
        owner.on("groupReadChanged", event => hints.push(event));
        const changed = nextEvent(reader, "groupHistoryChanged");
        const parallel = await Promise.all([send(1, "नमस्ते", id), send(1, "नमस्ते", id)]);
        assert.deepEqual(parallel.map(r => r.status).sort(), [200, 201]);
        const acknowledgements = await Promise.all(parallel.map(r => r.json()));
        assert.equal(acknowledgements[0].id, acknowledgements[1].id);
        assert.equal((await send(1, "changed", id)).status, 409);
        const row = (await page(2)).messages[0];
        assert.equal(row.author, "TextReader"); assert.equal(row.mine, false);
        assert.equal(row.audience, undefined); assert.equal(row.sender, undefined);
        assert.equal(Date.parse(row.expiresAt) - Date.parse(row.createdAt), 259200000);
        assert.deepEqual(await changed, [group]);
        const inbox = await summary(2);
        assert.equal(inbox.unread, 1);
        assert.equal(inbox.last.text, row.text);
        assert.equal(inbox.last.author, "TextReader");
        assert.ok(inbox.unreadUntil > Date.now());
        assert.equal(inbox.seats, undefined);
        assert.equal(inbox.last.sender, undefined);
        assert.equal((await summary(1)).unread, 0);
        assert.equal((await summary(0)).unread, 1);
        assert.equal((await read(2, row.id, seats[1])).status, 404);
        assert.equal((await read(2, { $ne: null })).status, 400);
        const marked = nextEvent(reader, "groupReadChanged");
        assert.equal((await read(2, row.id)).status, 204);
        assert.deepEqual(await marked, [group]);
        assert.equal((await summary(2)).unread, 0);
        assert.equal((await summary(0)).unread, 1);
        assert.deepEqual(hints, []);
        const markAll = n => request("/api/messages/read-all", "PUT", undefined, tokens[n]);
        const refresh = nextEvent(owner, "inboxReadChanged");
        assert.equal((await markAll(0)).status, 204);
        await refresh;
        assert.equal((await summary(0)).unread, 0);
        assert.equal((await read(0, row.id)).status, 204);
        assert.equal((await summary(0)).unread, 0);
        reader.disconnect(); owner.disconnect();
        const blockURL = "/api/safety/blocks/" + ids[2];
        assert.equal((await request(blockURL, "PUT", null, tokens[1])).status, 204);
        assert.deepEqual(await content(2), []);
        assert.equal((await summary(2)).last, null);
        assert.equal((await read(2, row.id)).status, 409);
        assert.equal((await send(2, "while blocked")).status, 201);
        assert.ok(!(await content(1)).includes("while blocked"));
        assert.ok((await content(0)).includes("while blocked"));
        assert.equal((await request(blockURL, "DELETE", null, tokens[1])).status, 204);
        assert.ok(!(await content(1)).includes("while blocked"));
        assert.ok((await content(2)).includes("नमस्ते"));
        assert.equal((await summary(1)).last.text, "नमस्ते");

        // Identical timestamps exercise the ID tie-breaker. The expired fixture survives until TTL cleanup.
        const groupId = new ObjectId(group);
        const now = new Date(Date.now() - 1000);
        const fixture = { group: groupId, owner: ids[0], sender: ids[0], senderSeat: groupId,
            audience: seats.map(s => new ObjectId(s)), createdAt: now };
        const seeded = await texts.insertMany(Array.from({ length: 36 }, (_, i) => ({ ...fixture,
            clientMessageId: key(), text: "row " + i, ...(i === 35 && { createdAt: new Date(Date.now() - 259201000), text: "expired" }) })));
        assert.equal((await summary(1)).unread, 35);
        const mark = i => read(1, String(seeded.insertedIds[i]));
        assert.equal((await mark(35)).status, 409);
        await Promise.all([mark(20), mark(27)]);
        assert.equal((await mark(17)).status, 204);
        assert.equal((await summary(1)).unread, 7, "same-ms IDs are ordered, stale tabs cannot regress the marker");
        const delta = (n, cursor) => api(n, thread() + "/messages?since=" + encodeURIComponent(cursor));
        const first = await page(1);
        assert.equal((await summary(1)).membership, seats[1]);
        assert.equal((await delta(2, first.sync)).status, 400);
        assert.equal((await delta(1, first.next)).status, 400);
        assert.equal((await history(1, first.sync)).status, 400);
        assert.equal((await delta(1, "invalid")).status, 400);
        const same = await (await delta(1, first.sync)).json();
        assert.equal(same.delta, true);
        assert.equal(same.messages.length, 0);
        assert.equal(same.retained.length, 30);
        assert.ok(same.retained.every(item => !("text" in item) && !("sender" in item)));
        assert.equal(first.messages.length, 30); assert.ok(first.next);
        assert.equal((await history(2, first.next)).status, 400);
        assert.equal((await send(0, "newest")).status, 201);
        const newer = await (await delta(1, first.sync)).json();
        assert.equal(newer.delta, true);
        assert.deepEqual(newer.messages.map(m => m.text), ["newest"]);
        assert.equal(newer.retained.length, 29);
        assert.equal((await mark(34)).status, 204);
        assert.equal((await summary(1)).unread, 1, "a later arrival stays unread");
        assert.equal((await summary(1)).last.text, "newest");
        const older = await page(1, first.next);
        const all = [...older.messages, ...first.messages];
        assert.equal(new Set(all.map(r => r.id)).size, all.length);
        assert.equal(all.filter(r => r.text.startsWith("row ")).length, 35);
        assert.ok(!all.some(r => ["before membership", "while blocked", "expired", "newest"].includes(r.text)));
        const unreadBefore = (await summary(2)).unread;
        assert.equal((await markAll(1)).status, 204);
        assert.equal((await summary(1)).unread, 0);
        assert.equal((await summary(2)).unread, unreadBefore);
        assert.equal((await send(0, "after mark all")).status, 201);
        assert.equal((await summary(1)).unread, 1);
        const oldSeat = seats[1];
        assert.equal((await api(1, thread() + "/seats/" + oldSeat, "DELETE")).status, 204);
        assert.equal((await history(1)).status, 404);
        assert.equal((await send(1, "after leave")).status, 404);
        assert.equal(await summary(1), undefined);
        assert.equal((await mark(34)).status, 404);
        await invite(1); await join(1);
        assert.equal((await summary(1)).last, null);
        assert.equal((await summary(1)).unread, 0);
        assert.equal((await read(1, row.id, oldSeat)).status, 404);
        assert.deepEqual(await content(1), []);
        assert.equal((await history(1, first.next)).status, 400);
        assert.equal((await delta(1, first.sync)).status, 400);
        assert.equal((await send(1, "old draft", key(), oldSeat)).status, 404);
        assert.equal((await send(1, "नमस्ते", id)).status, 409);
        const preQuota = key();
        assert.equal((await send(1, "after rejoin", preQuota)).status, 201);
        // Reserve one last place, then race two different sends. Seed the next window as well for clock-boundary tests.
        const minute = Math.floor(Date.now() / 60000);
        const windows = db.collection("grouptextwindows");
        for (const m of [minute, minute + 1]) {
            await windows.updateOne({ _id: ids[1] + "/" + m }, { $set: { user: ids[1],
                expiresAt: new Date((m + 2) * 60000), keys: Array.from({ length: 29 }, key) } }, { upsert: true });
        }
        const outcomes = await Promise.all([send(1, "last place"), send(1, "another send")]);
        assert.deepEqual(outcomes.map(r => r.status).sort(), [201, 429]);
        assert.equal((await send(1, "over quota")).status, 429);
        assert.equal((await send(1, "after rejoin", preQuota)).status, 200);

        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[1])).status, 200);
        assert.equal(await texts.countDocuments({ sender: ids[1] }), 0);
        assert.equal(await windows.countDocuments({ user: ids[1] }), 0);
        assert.equal((await request("/api/safety/blocks/" + ids[0], "PUT", null, tokens[2])).status, 204);
        assert.equal((await history(2)).status, 404);
        assert.equal((await send(2, "on blocked connection")).status, 404);
        assert.equal(await summary(2), undefined);
        assert.equal((await api(0, thread(), "DELETE")).status, 204);
        assert.equal(await texts.countDocuments({ group: groupId }), 0);
        assert.equal((await history(0)).status, 404);
        group = (await (await api(0, "", "POST", { name: "Second group" })).json()).id;
        seats[0] = group;
        assert.equal((await send(0, "owner deletion")).status, 201);
        assert.equal((await request("/api/users/me", "DELETE", { password }, tokens[0])).status, 200);
        assert.equal(await texts.countDocuments({ owner: ids[0] }), 0);
    } finally {
        await db.collection("grouptextwindows").deleteMany({ user: scope });
        await texts.deleteMany({ owner: scope }); await groups.deleteMany({ owner: scope });
        await links.deleteMany({ $or: [{ requester: scope }, { recipient: scope }] });
        await db.collection("devicesessions").deleteMany({ userId: scope }); await users.deleteMany({ _id: scope });
    }
};

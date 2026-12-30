const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

module.exports = async function checkGroupReports({ request, db }) {
    const users = db.collection("users"), groups = db.collection("privategroups");
    const links = db.collection("connections"), reports = db.collection("messagereports");
    const password = randomBytes(18).toString("hex"), hash = await bcrypt.hash(password, 10);
    const accounts = ["Owner", "Writer", "Reader", "Pending"].map(n => ({
        username: "ReportGroup" + n, email: "rg" + n + "@example.test", password: hash
    }));
    const { insertedIds: ids } = await users.insertMany(accounts);
    const all = { $in: Object.values(ids) };
    const tokens = [], seats = [];
    let id;
    const api = (n, method, path, body) => request("/api/groups/" + id + path, method, body, tokens[n]);
    const report = (n, msg, extra = {}) => api(n, "POST", "/messages/" + msg + "/reports",
        { reason: "harassment", membership: seats[n], ...extra });
    async function invite(n) {
        assert.equal((await api(0, "PUT", "/invitations/" + ids[n])).status, 204);
        seats[n] = (await (await api(n, "GET", "")).json()).seatId;
    }
    async function join(n) { assert.equal((await api(n, "PUT", "/seats/" + seats[n] + "/join")).status, 204); }
    async function send(n, text) {
        const result = await api(n, "POST", "/messages", { text, membership: seats[n], clientMessageId: Date.now() + "." + randomUUID() });
        assert.equal(result.status, 201);
        return (await result.json()).id;
    }
    try {
        for (const account of accounts) {
            const login = await request("/api/auth/login", "POST", { email: account.email, password });
            assert.equal(login.status, 200);
            tokens.push((await login.json()).token);
        }
        await links.insertMany([1, 2, 3].map(n => ({ requester: ids[0], recipient: ids[n], status: "accepted",
            pairKey: [ids[0], ids[n]].map(String).sort().join("_") })));
        id = (await (await request("/api/groups", "POST", { name: "Review chat" }, tokens[0])).json()).id;
        seats[0] = id;
        const before = await send(0, "Before the invitations");
        assert.equal((await report(2, before, { membership: id })).status, 404);
        for (const n of [1, 2, 3]) await invite(n);
        await join(1); await join(2);
        const excerpt = "💬".repeat(279) + "文";
        const message = await send(1, excerpt + " more text");
        assert.equal((await report(9, message)).status, 401);
        assert.equal((await report(1, message)).status, 404);
        assert.equal((await report(2, before)).status, 404);
        assert.equal((await report(3, message)).status, 404);
        assert.equal((await report(2, message, { membership: seats[0] })).status, 404);
        assert.equal((await report(2, "invalid")).status, 404);
        assert.equal((await report(2, message, { reason: "invalid" })).status, 400);
        assert.equal((await report(2, message, { details: "x".repeat(501) })).status, 400);

        const original = { reason: "spam", details: "  reviewed  ", excerpt: "client copy", target: String(ids[0]) };
        const [a,b,c] = await Promise.all([report(2, message, original), report(2, message, original), report(0, message)]);
        assert.deepEqual([a.status,b.status].sort(), [200,201]); assert.equal(c.status, 201);
        const receipt = (await a.json()).receipt;
        assert.equal((await b.json()).receipt, receipt);
        assert.notEqual((await c.json()).receipt, receipt);
        const unchanged = await report(2, message, { reason: "other", details: "new feedback" });
        assert.equal(unchanged.status, 200); assert.equal((await unchanged.json()).receipt, receipt);
        const record = await reports.findOne({ _id: new ObjectId(receipt) });
        assert.equal(record.excerpt, excerpt); assert.equal(record.reason, "spam"); assert.equal(record.details, "reviewed");
        assert.equal(String(record.group), id); assert.equal(String(record.groupMessage), message);
        assert.equal(String(record.target), String(ids[1])); assert.equal(String(record.reporter), String(ids[2]));
        assert.equal(record.expiresAt - record.createdAt, 7 * 86400000);
        assert.equal(record.audience, undefined);
        const indexes = await reports.indexes();
        assert.ok(indexes.some(i => i.unique && i.key.groupMessage && i.partialFilterExpression?.groupMessage?.$type === "objectId"));
        const history = await (await api(0, "GET", "/messages")).json();
        assert.ok(!JSON.stringify(history).includes(receipt));

        const expired = await send(1, "Expired text");
        await db.collection("grouptexts").updateOne({ _id: new ObjectId(expired) }, { $set: { createdAt: new Date(Date.now() - 259201000) } });
        assert.equal((await report(2, expired)).status, 404);
        const other = (await (await request("/api/groups", "POST", { name: "Second chat" }, tokens[0])).json()).id;
        assert.equal((await request("/api/groups/" + other + "/messages/" + message + "/reports", "POST",
            { reason: "spam", membership: other }, tokens[0])).status, 404);
        const block = "/api/safety/blocks/" + ids[1];
        assert.equal((await request(block, "PUT", null, tokens[2])).status, 204);
        assert.equal((await report(2, message)).status, 404);
        const during = await send(1, "During block");
        assert.equal((await request(block, "DELETE", null, tokens[2])).status, 204);
        assert.equal((await report(2, during)).status, 404);

        // A pre-upgrade direct-message receipt and a group receipt already occupy two of the five daily places.
        const legacyId = new ObjectId(), today = new Date();
        await reports.insertOne({ _id: legacyId, reporter: ids[2], target: ids[0], day: today.toISOString().slice(0,10),
            slot: 1, excerpt: "Legacy", reason: "other", details: "", sentAt: today, createdAt: today,
            expiresAt: new Date(+today + 7 * 86400000) });
        const fixtures = [];
        for (let i = 0; i < 5; i++) fixtures.push(await send(1, "Item " + i));
        const quota = await Promise.all(fixtures.map(m => report(2, m)));
        assert.equal(quota.filter(r => r.status === 201).length, 3); assert.equal(quota.filter(r => r.status === 429).length, 2);
        assert.equal((await report(2, message)).status, 200);

        const oldSeat = seats[2];
        assert.equal((await api(0, "DELETE", "/seats/" + oldSeat)).status, 204);
        assert.equal((await report(2, message)).status, 404);
        await invite(2); await join(2);
        assert.equal((await report(2, message)).status, 404);
        assert.equal((await report(2, message, { membership: oldSeat })).status, 404);
        const fresh = await send(1, "New seat");
        assert.equal((await report(2, fresh, { membership: oldSeat })).status, 404);
        assert.equal((await request("/api/safety/blocks/" + ids[0], "PUT", null, tokens[2])).status, 204);
        assert.equal((await report(2, fresh)).status, 404);
        assert.equal((await api(0, "DELETE", "")).status, 204);
        assert.equal((await report(0, message)).status, 404);
        assert.ok(await reports.findOne({ _id: new ObjectId(receipt) }));
        assert.equal((await request("/api/users/me", "DELETE", {password}, tokens[2])).status, 200);
        assert.equal(await reports.countDocuments({reporter: ids[2]}), 0);
        assert.equal(await reports.countDocuments({reporter: ids[0], groupMessage: new ObjectId(message)}), 1);
        assert.equal((await request("/api/users/me", "DELETE", {password}, tokens[1])).status, 200);
        assert.equal(await reports.countDocuments({target: ids[1]}), 0);
    } finally {
        await reports.deleteMany({ reporter: all }); await groups.deleteMany({ owner: all });
        await db.collection("grouptexts").deleteMany({ owner: all });
        await db.collection("grouptextwindows").deleteMany({ user: all });
        await links.deleteMany({ $or: [{ requester: all }, { recipient: all }] });
        await db.collection("devicesessions").deleteMany({ userId: all }); await users.deleteMany({ _id: all });
    }
};

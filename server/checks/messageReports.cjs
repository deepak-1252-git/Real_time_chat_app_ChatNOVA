const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");

module.exports = async function checkMessageReports({ db, request }) {
    const password = randomBytes(18).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const accounts = ["Reporter", "Author", "Observer"].map(username => ({
        username, email: username + "@example.test", password: hash
    }));
    const { insertedIds: ids } = await db.collection("users").insertMany(accounts);
    const users = { $in: Object.values(ids) };
    try {
        const tokens = await Promise.all(accounts.map(async ({email}) => {
            const response = await request("/api/auth/login", "POST", {email, password});
            return (await response.json()).token;
        }));
        const pairKey = [String(ids[0]), String(ids[1])].sort().join("_");
        await db.collection("connections").insertOne({pairKey, requester: ids[0], recipient: ids[1], status: "accepted"});
        const original = "📨".repeat(279) + "文" + " extras";
        const messages = Array.from({length: 8}, (_, i) => ({
            sender: ids[1], receiver: ids[0], message: i ? "fixture " + i : original,
            createdAt: new Date(Date.now() - (i === 7 ? 259210000 : 10000))
        }));
        const { insertedIds: mids } = await db.collection("messages").insertMany(messages);
        const report = (actor, n, extra = {}) => request("/api/safety/messages/" + mids[n] + "/reports",
            "POST", {reason: "harassment", ...extra}, tokens[actor]);
        assert.equal((await report(9, 0)).status, 401);
        assert.equal((await report(1, 0)).status, 404);
        assert.equal((await report(2, 0)).status, 404);
        assert.equal((await report(0, 7)).status, 404);
        assert.equal((await report(0, 0, {details: "x".repeat(501)})).status, 400);
        assert.equal((await report(0, 0, {reason: "invalid"})).status, 400);
        const reports = db.collection("messagereports");
        const [a,b] = await Promise.all([report(0, 0, {reason: "threat", excerpt: "client text", target: ids[2]}), report(0, 0, {reason: "threat"})]);
        assert.deepEqual([a.status,b.status].sort(), [200,201]);
        assert.equal((await a.json()).receipt, (await b.json()).receipt);
        const record = await reports.findOne({_id: mids[0]});
        assert.equal(record.reason, "threat");
        assert.equal(record.excerpt, "📨".repeat(279) + "文");
        assert.equal(String(record.target), String(ids[1]));
        assert.equal(record.expiresAt - record.createdAt, 7 * 86400000);
        assert.ok((await reports.indexes()).some(index => index.key.expiresAt === 1 && index.expireAfterSeconds === 0));
        const remaining = await Promise.all([1,2,3,4,5,6].map(i => report(0, i)));
        assert.equal(remaining.filter(r => r.status === 201).length, 4);
        assert.equal(remaining.filter(r => r.status === 429).length, 2);
        assert.equal((await report(0, 0)).status, 200);
        await request("/api/safety/blocks/" + ids[1], "PUT", null, tokens[0]);
        assert.equal((await report(0, 0)).status, 404);
        const deletion = await request("/api/users/me", "DELETE", {password}, tokens[1]);
        assert.equal(deletion.status, 200);
        assert.equal(await reports.countDocuments({reporter: ids[0]}), 0);
    } finally {
        await db.collection("devicesessions").deleteMany({ userId: users });
        await db.collection("connections").deleteMany({ requester: users });
        await db.collection("messages").deleteMany({ sender: users });
        await db.collection("messagereports").deleteMany({ reporter: users });
        await db.collection("users").deleteMany({ _id: users });
    }
};

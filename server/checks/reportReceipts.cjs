const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");

module.exports = async function checkReportReceipts({ db, request }) {
    const users = db.collection("users"), reports = db.collection("messagereports");
    const password = randomBytes(16).toString("hex"), hash = await bcrypt.hash(password, 10);
    const accounts = ["First", "Second", "Third"].map(name => ({ _id: new ObjectId(),
        username: "Receipt" + name, email: "receipt" + name + "@example.test", password: hash }));
    const [owner, peer, staff] = accounts.map(a => a._id);
    const now = Date.now(), day = 86400000, path = "/api/safety/message-receipts";
    const keys = ["expiresAt", "reason", "receipt", "source", "status", "submittedAt"];
    const ids = { $in: [owner, peer, staff] };
    function fixture(reporter, target, ago, slot, extra = {}) {
        const createdAt = new Date(now - ago);
        return { _id: new ObjectId(), reporter, target, day: createdAt.toISOString().slice(0,10),
            slot, createdAt, sentAt: createdAt, expiresAt: new Date(+createdAt + 7 * day),
            reason: "spam", excerpt: "private content", details: "private feedback", ...extra };
    }
    async function get(token, query = "") {
        const response = await request(path + query, "GET", null, token);
        assert.equal(response.status, 200);
        assert.match(response.headers.get("cache-control"), /no-store/);
        const body = await response.json();
        assert.ok(Number.isFinite(Date.parse(body.asOf)));
        return body.receipts;
    }
    await users.insertMany(accounts);
    try {
        const tokens = [];
        for (const a of accounts) {
            const response = await request("/api/auth/login", "POST", { email: a.email, password });
            assert.equal(response.status, 200);
            tokens.push((await response.json()).token);
        }
        assert.equal((await request(path, "GET")).status, 401);
        const assigned = { reviewState: "assigned", reviewer: staff, leaseId: new ObjectId(),
            leaseUntil: new Date(now + day), reviewLog: [{ _id: new ObjectId(), reviewer: staff, opens: 1 }] };
        const legacy = fixture(owner, peer, day, 0);
        const groupMessage = new ObjectId();
        const active = fixture(owner, peer, 5000, 0, { ...assigned, group: new ObjectId(), groupMessage });
        const stale = fixture(owner, peer, 5000, 1, { ...assigned, reviewer: new ObjectId(), leaseUntil: new Date(now - 1) });
        const closed = fixture(owner, peer, 3000, 2, { reviewState: "closed", reviewer: staff, decidedAt: new Date(now),
            decisionReason: "other_policy_violation", outcome: "violation" });
        const expired = fixture(owner, peer, 7 * day + 1000, 0);
        const other = fixture(staff, peer, 6000, 0, { group: active.group, groupMessage });
        await reports.insertMany([legacy, active, stale, closed, expired, other]);
        const history = await get(tokens[0]);
        assert.deepEqual(history.map(r => r.receipt), [closed, stale, active, legacy].map(r => String(r._id)));
        assert.deepEqual(history.map(r => r.status), ["reviewed", "received", "in_review", "received"]);
        for (const row of history.slice(1)) assert.deepEqual(Object.keys(row).sort(), keys);
        assert.deepEqual(Object.keys(history[0]).sort(), [...keys, "outcome", "reviewedAt"].sort());
        assert.deepEqual([history[0].outcome, history[0].reviewedAt], ["violation", closed.decidedAt.toISOString()]);
        assert.equal(history[2].source, "group"); assert.equal(history[3].source, "direct");
        assert.deepEqual(await get(tokens[1], "?reporter=" + owner + "&receipt=" + active._id), []);
        assert.deepEqual((await get(tokens[2])).map(r => r.receipt), [String(other._id)]);
        // Deleting the reported account also removes its reports from the remaining account’s history.
        const deletion = await request("/api/users/me", "DELETE", { password }, tokens[1]);
        assert.equal(deletion.status, 200);
        assert.deepEqual(await get(tokens[0]), []);
        assert.equal((await request(path, "GET", null, tokens[1])).status, 401);
        const fullWeek = Array.from({ length: 35 }, (_, i) => fixture(owner, staff, Math.floor(i / 5) * day, i % 5));
        await reports.insertMany(fullWeek);
        const expected = fullWeek.sort((a, b) => b.createdAt - a.createdAt || String(b._id).localeCompare(String(a._id)));
        assert.deepEqual((await get(tokens[0])).map(r => r.receipt), expected.map(r => String(r._id)));
        assert.ok((await reports.indexes()).some(i => i.key.reporter === 1 && i.key.createdAt === -1 && i.key._id === -1));
    } finally {
        await reports.deleteMany({ reporter: ids });
        await db.collection("devicesessions").deleteMany({ userId: ids });
        await users.deleteMany({ _id: ids });
    }
};

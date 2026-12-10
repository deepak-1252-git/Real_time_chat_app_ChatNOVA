const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");
const { TOTP } = require("otpauth");

module.exports = async function messageReview({ baseURL, origin, db, reviewers, request }) {
    const users = db.collection("users"), sessions = db.collection("devicesessions");
    const reports = db.collection("messagereports"), access = db.collection("reviewaccesses");
    const ids = [...reviewers.map(r => r.id), new ObjectId(), new ObjectId()];
    const password = randomBytes(18).toString("hex"), hash = await bcrypt.hash(password, 10);
    const accounts = ids.map((_id, i) => ({ _id, username: "ReviewTest" + i, email: "review" + i + "@example.test", password: hash }));
    const filter = { $in: ids };
    const url = baseURL + "/api/review";
    async function login(i) {
        const response = await fetch(baseURL + "/api/auth/web/login", { method: "POST", headers: {
            Origin: origin, "Content-Type": "application/json", "X-ChatNOVA-Web": "1"
        }, body: JSON.stringify({ email: accounts[i].email, password }) });
        assert.equal(response.status, 200);
        return (await response.json()).token;
    }
    function api(path, token, key, body) {
        const headers = { Origin: origin, "Content-Type": "application/json" };
        if (token) headers.Authorization = "Bearer " + token;
        if (key) headers["X-ChatNOVA-Review"] = key;
        return fetch(url + path, { method: path === "/access" ? "GET" : "POST", headers, body: body && JSON.stringify(body) });
    }
    await users.insertMany(accounts);
    try {
        const [a, b, limiter, ordinary, secondSession] = await Promise.all([0,1,2,3,0].map(login));
        assert.equal((await api("/access")).status, 401);
        assert.equal((await api("/access", ordinary)).status, 403);
        const legacy = await (await request("/api/auth/login", "POST", { email: accounts[0].email, password })).json();
        assert.equal((await api("/access", legacy.token)).status, 403);
        assert.equal((await api("/access", a)).status, 204);
        assert.equal((await api("/next", a)).status, 403);
        assert.equal((await api("/unlock", ordinary, null, { code: "000000" })).status, 403);
        for (let i = 0; i < 5; i++) assert.equal((await api("/unlock", limiter, null, { code: "invalid" })).status, 403);
        assert.equal((await api("/unlock", limiter, null, { code: "invalid" })).status, 429);
        const code = i => new TOTP({ secret: reviewers[i].seed }).generate();
        const otp = code(0);
        const attempts = await Promise.all([a, a].map(token => api("/unlock", token, null, { code: otp })));
        assert.deepEqual(attempts.map(r => r.status).sort(), [200,403]);
        const { key } = await attempts.find(r => r.ok).json();
        assert.equal((await api("/unlock", secondSession, null, { code: otp })).status, 403);
        assert.equal((await api("/next", secondSession, key)).status, 403);
        const bGrant = await api("/unlock", b, null, { code: code(1) });
        assert.equal(bGrant.status, 200);
        const keyB = (await bGrant.json()).key;
        const report = (i, reporter, target, extra = {}) => ({
            _id: new ObjectId(), reporter, target, slot: i, day: "2026-01-01", reason: "spam",
            excerpt: "private excerpt " + i, details: "private note", sentAt: new Date(),
            createdAt: new Date(Date.now() - (10 - i) * 1000), expiresAt: new Date(Date.now() + 600000), ...extra
        });
        // Both reviewers are parties to the first two reports. The third is physically present but expired.
        const fixtures = [report(0, ids[0], ids[1]), report(1, ids[1], ids[0]),
            report(2, ids[3], ids[4], { expiresAt: new Date(0) }), report(3, ids[3], ids[4]),
            report(4, ids[4], ids[3], { group: new ObjectId(), groupMessage: new ObjectId() })];
        await reports.insertMany(fixtures);
        const next = async (token, proof) => {
            const response = await api("/next", token, proof);
            assert.equal(response.status, 200);
            assert.match(response.headers.get("cache-control"), /no-store/);
            return (await response.json()).item;
        };
        const [first, repeat] = await Promise.all([next(a,key), next(a,key)]);
        assert.deepEqual(first, repeat);
        assert.equal(first.id, String(fixtures[3]._id));
        assert.deepEqual(Object.keys(first).sort(), ["id","lease","reason","receivedAt","source","until"]);
        assert.equal(first.source, "direct");
        const second = await next(b,keyB);
        assert.equal(second.id, String(fixtures[4]._id)); assert.equal(second.source, "group");
        function open(item, token, proof) { return api("/" + item.id + "/open", token, proof, { lease: item.lease }); }
        const reason = { violation: "harassment", no_violation: "within_policy", insufficient_context: "excerpt_inconclusive" };
        function decide(item, outcome, reasonCode = reason[outcome]) {
            return api("/" + item.id + "/decision", a, key, { lease: item.lease, outcome, reasonCode });
        }
        assert.equal((await open(first, b, keyB)).status, 404);
        assert.equal((await open({ ...first, lease: second.lease }, a, key)).status, 404);
        assert.equal((await decide(first, "violation")).status, 404);
        const evidence = await open(first, a, key);
        assert.equal(evidence.status, 200);
        assert.deepEqual(await evidence.json(), { excerpt: fixtures[3].excerpt, details: fixtures[3].details,
            sentAt: fixtures[3].sentAt.toISOString() });
        assert.equal((await decide(first, "bad")).status, 400);
        assert.equal((await decide(first, "violation", "within_policy")).status, 400);
        const competing = await Promise.all(["violation", "no_violation"].map(value => decide(first, value)));
        assert.deepEqual(competing.map(r => r.status).sort(), [200,409]);
        const saved = await competing.find(r => r.ok).json();
        assert.deepEqual(await (await decide(first, saved.outcome)).json(), saved);
        assert.equal((await open(first, a, key)).status, 404);
        const closed = await reports.findOne({ _id: fixtures[3]._id });
        assert.equal(closed.decisionReason, reason[saved.outcome]);
        assert.equal(closed.reviewState, "closed"); assert.equal(String(closed.reviewer), String(ids[0]));
        assert.equal(closed.reviewLog.length, 1); assert.equal(closed.reviewLog[0].opens, 1);
        assert.ok(closed.reviewLog[0].lastOpenedAt); assert.deepEqual(closed.expiresAt, fixtures[3].expiresAt);
        assert.equal(await next(a,key), null);
        // Simulate expiry and cross-reviewer reassignment. Previous lease and previous owner are invalid immediately.
        await reports.updateOne({ _id: fixtures[4]._id }, { $set: { leaseUntil: new Date(0) } });
        const reclaimed = await next(a,key); assert.equal(reclaimed.id, second.id); assert.notEqual(reclaimed.lease, second.lease);
        assert.equal((await open(second,b,keyB)).status, 404);
        assert.equal((await open(reclaimed,a,key)).status, 200);
        assert.equal((await reports.findOne({ _id: fixtures[4]._id })).reviewLog.length, 2);
        await reports.updateOne({ _id: fixtures[4]._id }, { $set: { expiresAt: new Date(0) } });
        assert.equal((await open(reclaimed,a,key)).status, 404);
        assert.equal((await decide(reclaimed, "insufficient_context")).status, 404);
        assert.equal(await next(a,key), null);
        // A photo snapshot is private until an assigned participant-independent reviewer opens it.
        const photo = await require("sharp")({ create: { width: 3, height: 3, channels: 3, background: "green" } }).jpeg().toBuffer();
        const photoCase = report(5, ids[3], ids[4], { reportedPost: new ObjectId(), photoEvidence: photo,
            photoAlt: "Green garden", excerpt: "Garden caption" });
        await reports.insertOne(photoCase);
        const assigned = await next(a,key);
        assert.equal(assigned.id, String(photoCase._id)); assert.equal(assigned.source, "post");
        assert.deepEqual(Object.keys(assigned).sort(), ["id","lease","reason","receivedAt","source","until"]);
        assert.equal((await open(assigned,b,keyB)).status,404);
        const imageEvidence = await open(assigned,a,key);
        assert.equal(imageEvidence.status,200);
        assert.deepEqual(await imageEvidence.json(), { photo: "data:image/jpeg;base64," + photo.toString("base64"),
            alt: photoCase.photoAlt, excerpt: photoCase.excerpt, details: photoCase.details, sentAt: photoCase.sentAt.toISOString() });
        assert.equal((await reports.findOne({ _id: photoCase._id })).reviewLog[0].opens,1);
        assert.equal((await decide(assigned,"no_violation")).status,200);
        assert.equal((await open(assigned,a,key)).status,404);
        // The receipt stays with its reporter. Its expiry and initial decision survive the appeal.
        const appealNote = "$outcome";
        const receiptPath = "/api/safety/message-receipts";
        const appeal = (token, note, id = assigned.id) => request(receiptPath + "/" + id + "/appeal", "POST", { note }, token);
        const receipt = async () => {
            const response = await request(receiptPath, "GET", null, ordinary);
            return (await response.json()).receipts.find(row => row.receipt === assigned.id);
        };
        assert.equal((await appeal(null, appealNote)).status, 401);
        assert.equal((await appeal(a, appealNote)).status, 404);
        assert.equal((await appeal(ordinary, appealNote, "not-a-receipt")).status, 404);
        assert.equal((await appeal(ordinary, "   ")).status, 400);
        assert.equal((await appeal(ordinary, "x".repeat(501))).status, 400);
        assert.equal((await appeal(ordinary, appealNote, reclaimed.id)).status, 404);
        const submitted = await Promise.all([appeal(ordinary, appealNote), appeal(ordinary, appealNote)]);
        assert.deepEqual(submitted.map(r => r.status), [204, 204]);
        assert.equal((await appeal(ordinary, "Different note")).status, 409);
        const pendingAppeal = await receipt();
        assert.equal(pendingAppeal.appeal.status, "received");
        assert.equal(pendingAppeal.appeal.originalOutcome, "no_violation");
        assert.equal(pendingAppeal.outcome, "no_violation");
        assert.equal(pendingAppeal.expiresAt, photoCase.expiresAt.toISOString());
        assert.deepEqual(Object.keys(pendingAppeal.appeal).sort(), ["originalOutcome", "originalReviewedAt", "status", "submittedAt"]);
        assert.equal((await decide(assigned, "no_violation")).status, 200);
        assert.equal((await decide(assigned, "violation")).status, 409);
        assert.equal(await next(a, key), null);
        const appealCase = await next(b, keyB);
        assert.equal(appealCase.id, assigned.id); assert.equal(appealCase.appeal, true);
        assert.notEqual(appealCase.lease, assigned.lease); assert.equal(appealCase.note, undefined);
        assert.equal((await receipt()).appeal.status, "in_review");
        assert.equal((await open(appealCase, a, key)).status, 404);
        const decideAppeal = () => api("/" + assigned.id + "/decision", b, keyB,
            { lease: appealCase.lease, outcome: "violation", reasonCode: "harassment" });
        assert.equal((await decideAppeal()).status, 404);
        const openedAppeal = await (await open(appealCase, b, keyB)).json();
        assert.deepEqual(openedAppeal.appeal, { note: appealNote, originalOutcome: "no_violation", originalReason: "within_policy" });
        assert.equal(openedAppeal.photo, "data:image/jpeg;base64," + photo.toString("base64"));
        assert.equal((await decideAppeal()).status, 200); assert.equal((await decideAppeal()).status, 200);
        const finalReceipt = await receipt();
        assert.equal(finalReceipt.appeal.status, "reviewed"); assert.equal(finalReceipt.outcome, "violation");
        assert.equal(finalReceipt.appeal.originalOutcome, "no_violation");
        assert.equal((await appeal(ordinary, appealNote)).status, 204);
        assert.equal((await appeal(ordinary, "Try another appeal")).status, 409);
        assert.equal(await next(a, key), null); assert.equal(await next(b, keyB), null);
        const audited = await reports.findOne({ _id: photoCase._id });
        assert.deepEqual(audited.reviewLog.map(entry => String(entry.reviewer)), [String(ids[0]), String(ids[1])]);
        assert.deepEqual(audited.reviewLog.map(entry => entry.opens), [1, 1]);
        await reports.updateOne({ _id: photoCase._id }, { $set: { expiresAt: new Date(0) } });
        assert.equal((await appeal(ordinary, appealNote)).status, 404);
        assert.equal((await decideAppeal()).status, 404);
        assert.equal((await decide(assigned, "no_violation")).status, 404);
        assert.equal(await receipt(), undefined);
        const hoursAgo = hours => new Date(Date.now() - hours * 3600000);
        const aged = report(6, ids[3], ids[4], { createdAt: hoursAgo(25) });
        const ordinaryCase = report(7, ids[4], ids[3], { reviewState: "queued", createdAt: hoursAgo(4) });
        const threat = report(8, ids[3], ids[4], { reason: "threat", createdAt: hoursAgo(1) });
        const expiredThreat = report(9, ids[3], ids[4], { reason: "threat", createdAt: hoursAgo(30), expiresAt: new Date(0) });
        const conflict = report(10, ids[0], ids[1], { reason: "threat", createdAt: hoursAgo(29) });
        const tiedThreat = report(11, ids[4], ids[3], { reason: "threat", createdAt: threat.createdAt });
        await reports.insertMany([ordinaryCase, expiredThreat, tiedThreat, conflict, aged, threat]);
        // The first priority group includes old reports, including records without reviewState.
        const oldest = await next(a, key);
        assert.equal(oldest.id, String(aged._id));
        const urgent = await next(b, keyB);
        assert.equal(urgent.id, String(threat._id));
        assert.deepEqual(await next(a, key), oldest);
        assert.deepEqual(await next(b, keyB), urgent);
        assert.equal((await open(urgent, a, key)).status, 404);
        assert.equal((await open(oldest, a, key)).status, 200);
        assert.equal((await decide(oldest, "insufficient_context")).status, 200);
        const claims = await Promise.all([next(a, key), next(a, key)]);
        assert.deepEqual(claims[0], claims[1]);
        assert.equal(claims[0].id, String(tiedThreat._id));
        assert.equal((await decide(claims[0], "violation", "threat")).status, 404);
        assert.equal((await open(claims[0], a, key)).status, 200);
        const decided = await decide(claims[0], "violation", "threat");
        assert.equal(decided.status, 200);
        assert.equal((await decided.json()).reasonCode, "threat");
        assert.equal((await decide(claims[0], "violation", "threat")).status, 200);
        assert.equal((await next(a, key)).id, String(ordinaryCase._id));
        assert.equal((await api("/lock", a, key)).status, 204);
        assert.equal((await api("/next", a, key)).status, 403);
        const accessRecord = await access.findOne({ _id: ids[1] });
        assert.ok(accessRecord.keyHash && accessRecord.keyHash !== keyB);
        await access.updateOne({ _id: ids[1] }, { $set: { seedTag: "former-seed" } });
        assert.equal((await api("/next", b, keyB)).status, 403);
        await access.updateOne({ _id: ids[1] }, { $set: { seedTag: accessRecord.seedTag, until: new Date(0) } });
        assert.equal((await api("/next", b, keyB)).status, 403);
        await sessions.updateMany({ userId: ids[1] }, { $set: { revokedAt: new Date() } });
        assert.equal((await api("/access", b)).status, 401);
    } finally {
        await Promise.all([reports.deleteMany({ reporter: filter }), access.deleteMany({ _id: filter }),
            sessions.deleteMany({ userId: filter }), users.deleteMany({ _id: filter })]);
    }
};

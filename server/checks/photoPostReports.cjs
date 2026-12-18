const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

async function checkPhotoPostReports({ db, request }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = ["Owner", "Reader", "Other", "Friend"].map(name => ({ _id: new ObjectId(), username: name + password.slice(0, 8),
        email: name + password + "@example.test", password: hash }));
    const ids = accounts.map(a => a._id), [owner, reader, other, friend] = ids;
    const users = db.collection("users"), posts = db.collection("posts"), reports = db.collection("messagereports");
    const follows = db.collection("follows"), connections = db.collection("connections");
    const pair = (a,b) => [String(a), String(b)].sort().join("_");
    const edge = from => ({ follower: from, target: owner, pairKey: pair(from,owner), status: "approved" });
    const photo = await sharp({ create: { width: 22, height: 13, channels: 3, background: "#5c9678" } }).jpeg().toBuffer();
    const at = new Date(Date.now() - 10 * 86400000);
    const rows = Array.from({length: 9}, (_,i) => ({ _id: new ObjectId(), author: owner, requestId: randomUUID(),
        createdAt: at, deleted: false, hour: 0, slot: i, audience: i === 8 ? "self" : "everyone",
        caption: i === 0 ? "" : "A green garden", alt: "Green leaves in the garden", photo }));
    const post = rows[0]._id;
    await users.insertMany(accounts);
    try {
        const tokens = await Promise.all(accounts.map(async a => {
            const r = await request("/api/auth/login", "POST", { email: a.email, password });
            assert.equal(r.status, 200); return (await r.json()).token;
        }));
        const api = (who,path,method = "GET",body) => request(path,method,body,tokens[who]);
        const feedback = { reason: "other", details: " Please review this photo. ", photoEvidence: "ignored", excerpt: "ignored", reporter: String(owner) };
        const report = (who,id = post,body = feedback) => api(who,"/api/v1/posts/" + id + "/reports","POST",body);
        const receipts = async who => {
            const r = await api(who,"/api/safety/message-receipts");
            assert.equal(r.status,200); return (await r.json()).receipts;
        };
        await posts.insertMany(rows); await follows.insertMany([edge(reader),edge(other)]);
        await connections.insertOne({ requester: owner, recipient: friend, pairKey: pair(owner,friend), status: "accepted" });
        assert.equal((await report(-1)).status,401);
        for (const [who,id] of [[0,post],[1,rows[8]._id],[1,new ObjectId()],[1,"invalid"]]) {
            const r = await report(who,id);
            assert.equal(r.status,404); assert.deepEqual(await r.json(), { message: "This post is unavailable." });
        }
        assert.equal((await report(1,post,{reason:"unknown"})).status,400);
        assert.equal((await report(1,post,{reason:"spam",details:"x".repeat(501)})).status,400);
        const attempts = await Promise.all(Array.from({length:6}, () => report(1)));
        assert.deepEqual(attempts.map(r=>r.status).sort(),[200,200,200,200,200,201]);
        const answers = await Promise.all(attempts.map(r => r.json()));
        const id = answers[0].receipt;
        assert.ok(answers.every(row => row.receipt === id && Object.keys(row).length === 1));
        const record = await reports.findOne({ _id: new ObjectId(id) });
        assert.equal(String(record.target),String(owner)); assert.equal(String(record.reporter),String(reader));
        assert.deepEqual(Buffer.from(record.photoEvidence.buffer),photo);
        assert.equal(record.photoAlt,rows[0].alt); assert.equal(record.excerpt,"");
        assert.equal(record.details,feedback.details.trim()); assert.equal(+record.sentAt,+at);
        assert.equal(record.expiresAt - record.createdAt,7 * 86400000);
        const otherReport = await report(2); assert.equal(otherReport.status,201);
        assert.notEqual((await otherReport.json()).receipt,id);
        const [receipt] = await receipts(1);
        assert.equal(receipt.source,"post"); assert.equal(receipt.receipt,id);
        assert.deepEqual(Object.keys(receipt).sort(),["expiresAt","reason","receipt","source","status","submittedAt"]);
        assert.deepEqual(await receipts(0),[]);
        assert.equal((await api(1,"/api/review/" + id + "/open","POST",{lease:String(new ObjectId())})).status,403);

        await connections.insertOne({ requester: other, recipient: owner, pairKey: pair(other,owner), status:"blocked", blockedBy:[other] });
        assert.equal((await report(2)).status,404);
        const remaining = rows.slice(1,6);
        const limited = await Promise.all(remaining.map(row => report(1,row._id)));
        assert.equal(limited.filter(r=>r.status===201).length,4);
        assert.equal(limited.filter(r=>r.status===429).length,1);
        assert.deepEqual(await (await report(1)).json(),{receipt:id});
        await connections.insertOne({ requester: reader, recipient: owner, pairKey: pair(reader,owner), status:"blocked", blockedBy:[owner] });
        assert.equal((await report(1)).status,404);
        assert.ok((await receipts(1)).some(r=>r.receipt===id));
        assert.equal((await api(0,"/api/v1/posts/" + post,"DELETE")).status,204);
        assert.deepEqual(Buffer.from((await reports.findOne({_id:record._id})).photoEvidence.buffer),photo);
        assert.equal((await api(0,"/api/users/me","DELETE",{password})).status,200);
        assert.equal(await reports.countDocuments({target:owner}),0);
    } finally {
        const all = { $in:ids };
        await reports.deleteMany({ reporter:all }); await posts.deleteMany({author:all});
        await follows.deleteMany({follower:all}); await connections.deleteMany({requester:all});
        await db.collection("devicesessions").deleteMany({userId:all}); await users.deleteMany({_id:all});
    }
}
module.exports = checkPhotoPostReports;
if (require.main === module) {
    (async () => {
        const uri = process.env.TEST_MONGO_URI, base = process.env.TEST_API_URL;
        if (!uri || !base) throw new Error("Set TEST_API_URL and TEST_MONGO_URI to the same disposable test installation.");
        const client = new MongoClient(uri);
        try {
            await client.connect();
            const request = (path, method = "GET", body, token) => fetch(new URL(path, base), {
                method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
                body: body == null ? undefined : JSON.stringify(body)
            });
            await checkPhotoPostReports({ db: client.db(), request });
            console.log("Photo post report checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

module.exports = async function checkChatPhotos({ db, request, baseURL, origin }) {
    const password = randomBytes(18).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const accounts = ["PhotoSender", "PhotoReceiver", "PhotoThird"].map(username =>
        ({ username, email: username + "@example.test", password: hash }));
    const { insertedIds: ids } = await db.collection("users").insertMany(accounts);
    const group = { $in: Object.values(ids) };
    const links = db.collection("connections"), messages = db.collection("messages");
    try {
        const tokens = await Promise.all(accounts.map(async u =>
            (await (await request("/api/auth/login", "POST", { email: u.email, password })).json()).token));
        await links.insertOne({ requester: ids[0], recipient: ids[1], status: "accepted",
            pairKey: [String(ids[0]), String(ids[1])].sort().join("_") });
        const path = "/api/messages/photos/";
        const key = () => Date.now() + "." + randomUUID();
        const image = await sharp({create:{width:1200,height:100,channels:3,background:"#246"}})
            .png().withMetadata({orientation:1}).toBuffer();
        const send = (id, data = image, user = 0, peer = 1) => fetch(baseURL + path + ids[peer] + "/" + id,
            { method:"POST", headers:{ Origin:origin, Authorization:"Bearer " + tokens[user], "Content-Type":"image/png" }, body:data });
        assert.equal((await send(key(), image, 2)).status,404);
        assert.equal((await send(key(), Buffer.from("invalid"))).status,422);
        assert.equal((await send(key(), Buffer.alloc(10_000_001))).status,413);
        const firstKey = key();
        const first = await send(firstKey);
        assert.equal(first.status,201);
        const row = (await first.json()).message;
        assert.equal(row.photo,true);
        const retry = await send(firstKey);
        assert.equal(retry.status,200); assert.equal((await retry.json()).message._id,row._id);
        assert.equal((await send(firstKey, Buffer.from("changed"))).status,409);
        const download = (who,id=row._id) => request(path + id,"GET",null,tokens[who]);
        for (const who of [0,1]) {
            const file = await download(who);
            assert.equal(file.status,200); assert.match(file.headers.get("cache-control"),/no-store/);
            assert.equal(file.headers.get("content-type"),"image/jpeg");
            const meta = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
            assert.equal(meta.width,1200); assert.equal(meta.exif,undefined);
        }
        assert.equal((await download(2)).status,404);
        assert.equal((await request(path + row._id,"GET")).status,401);
        const history = (await (await request("/api/messages/" + ids[0],"GET",null,tokens[1])).json()).messages;
        assert.equal(history.length,1); assert.equal(history[0].photo,true);
        for (const publicRow of [history[0],row]) {
            assert.equal(publicRow.photoData,undefined); assert.equal(publicRow.photoDigest,undefined);
        }
        const checkBlockedVoice = await require("./chatVoice.cjs")({ request, baseURL, origin, tokens, ids,
            key, messages, photoKey: firstKey, sendPhoto: send });
        const testKey = key();
        const extra = (await (await send(testKey)).json()).message;
        const shared = async () => (await (await request("/api/messages/" + ids[0] + "/actions/shared", "GET", null, tokens[1])).json()).photos;
        assert.ok((await shared()).some(m => m._id === extra._id));
        const erase = n => request("/api/messages/" + ids[1-n] + "/actions/delete", "POST", { ids: [extra._id] }, tokens[n]);
        assert.equal((await erase(1)).status, 404);
        assert.equal((await erase(0)).status, 204);
        assert.equal((await download(1, extra._id)).status, 404);
        assert.equal((await send(testKey)).status, 409);
        assert.ok(!(await shared()).some(m => m._id === extra._id));
        assert.equal((await messages.findOne({ clientMessageId: testKey })).photoData, undefined);
        const customKey = key();
        const custom = await sharp({ create: { width: 640, height: 320, channels: 4, background: "#27995580" } }).png().toBuffer();
        const sticker = await send(customKey + "?sticker=1", custom);
        assert.equal(sticker.status, 201);
        const stickerId = (await sticker.json()).message._id;
        const result = await download(1, stickerId);
        assert.equal(result.headers.get("content-type"), "image/png");
        const metadata = await sharp(Buffer.from(await result.arrayBuffer())).metadata();
        assert.equal(metadata.hasAlpha, true);
        assert.equal(metadata.width, 512);
        assert.equal((await send(customKey, custom)).status, 409);
        await messages.deleteOne({ sender: ids[0], clientMessageId: customKey });
        await messages.updateOne({sender:ids[0],clientMessageId:firstKey},{$set:{createdAt:new Date(Date.now()-48*3600000)}});
        assert.equal((await download(1)).status, 200);
        const hour = Math.floor(Date.now()/3600000);
        await messages.insertMany(Array.from({length:10},(_,i)=>({sender:ids[0],receiver:ids[1],
            createdAt:new Date(),photo:true,photoHour:hour,photoSlot:i+2,message:"Photo"})));
        assert.equal((await send(key())).status,429);
        await messages.updateOne({sender:ids[0],clientMessageId:firstKey},{$set:{createdAt:new Date(Date.now()-259210000)}});
        assert.equal((await download(1)).status,404);
        await messages.updateOne({sender:ids[0],clientMessageId:firstKey},{$set:{createdAt:new Date()}});
        await request("/api/safety/blocks/"+ids[0],"PUT",null,tokens[1]);
        assert.equal((await download(0)).status,404); assert.equal((await download(1)).status,404);
        assert.equal((await send(firstKey)).status,404);
        await checkBlockedVoice();
    } finally {
        await messages.deleteMany({sender:group}); await links.deleteMany({requester:group});
        await db.collection("devicesessions").deleteMany({userId:group}); await db.collection("users").deleteMany({_id:group});
    }
};

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { MongoClient, ObjectId } = require("mongodb");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

async function checkStories({ db, request, baseURL }) {
    const password = randomUUID(), hash = await bcrypt.hash(password, 10);
    const accounts = ["Owner", "Follower", "Friend", "Pending"].map(label => ({
        _id: new ObjectId(), username: label + password.slice(0,8), email: label + password + "@example.test", password: hash
    }));
    const ids = accounts.map(a => a._id), [owner, follower, friend, pending] = ids;
    const users = db.collection("users"), stories = db.collection("stories"), follows = db.collection("follows");
    const blocks = db.collection("connections"), reports = db.collection("messagereports");
    const pair = (a,b) => [String(a),String(b)].sort().join("_");
    const edge = (a,status) => ({ follower:a, target:owner, pairKey:pair(owner,a), status });
    const root = "/api/v1/stories/";
    const day = 86400000;
    const photo = await sharp({create:{width:36,height:64,channels:3,background:"green"}}).png().toBuffer();
    await users.insertMany(accounts);
    try {
        const tokens = await Promise.all(accounts.map(async a => {
            const r=await request("/api/auth/login","POST",{email:a.email,password});
            assert.equal(r.status,200); return (await r.json()).token;
        }));
        const api = (who,path,method="GET",body) => request(root + path,method,body,tokens[who]);
        const key = async () => (await (await api(0,"publish-key","POST")).json()).key;
        async function publish(k, audience="connections", image=photo, caption="Garden") {
            const form=new FormData();
            form.set("photo",new Blob([image],{type:"image/png"}),"garden.png");
            form.set("caption",caption);
            if (audience !== null) {
                form.set("alt","Green leaves");
                form.set("audience",audience);
            }
            return fetch(baseURL + root + k,{method:"POST",headers:{Authorization:"Bearer "+tokens[0]},body:form});
        }
        async function page(who,query="") {
            const r=await api(who,query);assert.equal(r.status,200);assert.match(r.headers.get("cache-control"),/no-store/);return r.json();
        }
        async function unavailable(who,id) {
            for (const suffix of ["","/photo"]) {
                const r=await api(who,id+suffix); assert.equal(r.status,404);
                assert.deepEqual(await r.json(),{message:"Story unavailable."});
            }
            assert.equal((await api(who,id+"/reports","POST",{reason:"spam"})).status,404);
        }
        assert.equal((await api(-1,"")).status,401); assert.equal((await api(-1,"publish-key","POST")).status,401);
        const k=await key(); assert.equal((await publish(k,"public")).status,400);
        assert.equal((await publish(k,"connections",Buffer.from("invalid"))).status,422);
        assert.equal((await publish((Date.now()-2*3600000)+"."+randomUUID())).status,409);
        assert.equal((await publish(k,"followers")).status,400);
        assert.equal((await publish(k,"everyone")).status,400);
        const wide = await sharp(photo).resize(80, 45).png().toBuffer();
        assert.equal((await publish(k,"connections",wide)).status,422);
        const words = Array(10).fill("सफर  🌅").join("\n");
        assert.equal((await publish(k,"connections",photo,words+"\tmore")).status,400);
        assert.equal((await publish(k,"connections",photo,"a".repeat(501))).status,400);
        const created=await publish(k,"connections",photo,words);assert.equal(created.status,201);const {id}=await created.json();
        assert.deepEqual(await (await publish(k,"connections",photo,words)).json(),{id});assert.equal((await publish(k,"self")).status,400);
        const own=(await page(0,id)).item;
        assert.equal(own.alt, "Story by " + accounts[0].username);
        assert.equal(own.caption,words);
        assert.equal(own.audience,"connections");
        assert.equal((await publish(k)).status,409);
        assert.equal(own.mine,true); assert.equal(Date.parse(own.expiresAt)-Date.parse(own.createdAt),day);
        const privateId=(await (await publish(await key())).json()).id;
        await stories.updateOne({_id:new ObjectId(privateId)},{$set:{audience:"followers"}});
        await follows.insertOne(edge(friend,"approved"));
        await blocks.insertMany([
            {requester:pending,recipient:owner,pairKey:pair(pending,owner),status:"pending"},
            {requester:follower,recipient:owner,pairKey:pair(follower,owner),status:"accepted"}
        ]);
        for(const who of [2,3]) { assert.deepEqual((await page(who)).items,[]); await unavailable(who,id); }
        await unavailable(1,privateId);assert.deepEqual((await page(1)).items.map(row=>row._id),[id]);
        assert.equal((await page(1,id)).item.mine,false);
        const seen = id + "/view", list = id + "/viewers";
        assert.equal((await api(0,seen,"PUT",{})).status,404);
        assert.equal((await api(3,seen,"PUT",{})).status,404);
        assert.equal((await api(1,list)).status,404);
        assert.equal((await api(1,seen,"PUT",{reaction:"bogus"})).status,400);
        assert.deepEqual((await page(0,list)).viewers,[]);
        assert.equal((await api(1,seen,"PUT",{})).status,200);
        assert.equal((await api(1,seen,"PUT",{reaction:"🔥"})).status,200);
        assert.equal((await (await api(1,seen,"PUT",{})).json()).reaction,"🔥");
        const viewers = (await page(0,list)).viewers;
        assert.equal(viewers.length,1);
        assert.equal(viewers[0].username,accounts[1].username);
        assert.equal(viewers[0].reaction,"🔥");
        assert.equal((await page(1,"?strip=1")).items[0].seen,true);
        assert.equal((await api(1,seen,"PUT",{reaction:null})).status,200);
        assert.equal((await page(0,list)).viewers[0].reaction,undefined);
        const media=await api(1,id+"/photo");assert.equal(media.headers.get("content-type"),"image/jpeg");
        assert.match(media.headers.get("cache-control"),/no-store/);
        assert.equal((await sharp(Buffer.from(await media.arrayBuffer())).metadata()).format,"jpeg");
        assert.equal((await api(1,id,"DELETE")).status,404);
        assert.equal((await api(0,id+"/reports","POST",{reason:"other"})).status,404);
        const r=await api(1,id+"/reports","POST",{reason:"other",details:"Photo evidence"});
        assert.equal(r.status,201);const receipt=await r.json();
        assert.deepEqual(await (await api(1,id+"/reports","POST",{reason:"other"})).json(),receipt);
        const receipts=await request("/api/safety/message-receipts","GET",null,tokens[1]);
        assert.equal((await receipts.json()).receipts[0].source,"story");
        const at=new Date(Date.now()-1000);
        const rows=Array.from({length:14},(_,slot)=>({_id:new ObjectId(),author:owner,requestId:randomUUID(),
            createdAt:at,expiresAt:new Date(+at+day),hour:1,slot,deleted:false,audience:"connections",alt:"Leaf"}));
        await stories.insertMany(rows);
        const first=await page(1),last=await page(1,"?before="+first.next);
        assert.equal(first.items.length,12); assert.equal(last.items.length,3); assert.equal(last.next,null);
        assert.equal(new Set([...first.items,...last.items].map(row=>row._id)).size,15);
        assert.equal((await api(0,"?before="+first.next)).status,400);
        assert.equal((await api(1,"?before=bad")).status,400);
        await blocks.updateOne({pairKey:pair(owner,follower)},{$set:{status:"blocked",blockedBy:[owner]}});
        await unavailable(1,id);assert.deepEqual((await page(1)).items,[]);
        await blocks.deleteOne({pairKey:pair(owner,follower)});
        await unavailable(1,id);assert.deepEqual((await page(1)).items,[]);
        await blocks.insertOne({requester:owner,recipient:follower,pairKey:pair(owner,follower),status:"accepted"});
        assert.equal((await page(1,id)).item.mine,false);
        const indexes=await stories.indexes();assert.ok(indexes.some(i=>i.key.expiresAt===1 && i.expireAfterSeconds===0));
        await stories.updateOne({_id:new ObjectId(id)},{$set:{expiresAt:new Date(Date.now()-1)}});
        await unavailable(1,id);await unavailable(0,id);assert.ok((await page(1)).items.every(row=>row._id!==id));
        // Replay a key from a genuine 24-hour lifecycle after TTL has removed its row.
        const expiredKey = (Date.now() - day - 1000) + "." + randomUUID();
        assert.equal((await publish(expiredKey)).status,409);
        assert.ok(await reports.findOne({_id:new ObjectId(receipt.receipt),reportedStory:new ObjectId(id)}));
        // Current client sends only the file and caption in legacy storage mode.
        const deleteKey=await key();
        const minimal = await publish(deleteKey, null);
        assert.equal(minimal.status, 201);
        const removable=(await minimal.json()).id;
        const saved = (await page(0,removable)).item;
        assert.equal(saved.audience,"connections");
        assert.equal(saved.alt,"Story by " + accounts[0].username);
        const views=db.collection("storyviews");
        assert.equal((await api(1,removable+"/view","PUT",{})).status,200);
        assert.equal(await views.countDocuments({story:new ObjectId(removable)}),1);
        assert.equal((await api(0,removable,"DELETE")).status,204);await unavailable(1,removable);
        assert.equal(await views.countDocuments({story:new ObjectId(removable)}),0);
        assert.equal((await publish(deleteKey)).status,409);
        const remaining=6-await stories.countDocuments({author:owner,hour:Math.floor(Date.now()/3600000)});
        for(let i=0;i<remaining;i++) assert.equal((await publish(await key())).status,201);
        assert.equal((await publish(await key())).status,429);
        assert.equal((await api(1,rows[0]._id+"/view","PUT",{})).status,200);
        assert.equal(await views.countDocuments({story:rows[0]._id}),1);
        assert.equal((await request("/api/users/me","DELETE",{password},tokens[0])).status,200);
        assert.equal(await stories.countDocuments({author:owner}),0);
        assert.equal(await views.countDocuments({story:rows[0]._id}),0);
    } finally {
        await db.collection("storyviews").deleteMany({viewer:{$in:ids}});
        const all={$in:ids}; await stories.deleteMany({author:all}); await follows.deleteMany({follower:all});
        await reports.deleteMany({reporter:all}); await blocks.deleteMany({requester:all});
        await db.collection("devicesessions").deleteMany({userId:all});await users.deleteMany({_id:all});
    }
}
module.exports = checkStories;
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
            await checkStories({ db: client.db(), request, baseURL: base });
            console.log("Story checks passed.");
        } finally { await client.close(); }
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
}

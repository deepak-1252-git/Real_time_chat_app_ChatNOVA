const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const bcrypt = require("bcryptjs");

module.exports = async function checkCallSessions({db, request, connect}) {
    const password = randomBytes(16).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    const docs = ["CallOrigin","CallPeer","CallOther"].map(username => ({
        username, email:username + "@example.test", password:hash
    }));
    const { insertedIds: ids } = await db.collection("users").insertMany(docs);
    const group = { $in:Object.values(ids) };
    const sockets = [];
    const pair = i => ({ requester:ids[0], recipient:ids[i], status:"accepted",
        pairKey:[String(ids[0]),String(ids[i])].sort().join("_") });
    try {
        await db.collection("connections").insertMany([pair(1),pair(2)]);
        const tokens = await Promise.all(docs.map(async u => (await (await request("/api/auth/login","POST",
            {email:u.email,password})).json()).token));
        const open = async i => {
            const s = await connect(tokens[i]);
            sockets.push(s);
            s.emit("call:ready");
            return s;
        };
        const [a, aTab, other] = await Promise.all([0,0,2].map(open));
        const ask = (s,name,data) => s.timeout(3000).emitWithAck("call:" + name,data);
        const event = (s,name) => once(s,"call:" + name,{signal:AbortSignal.timeout(3500)}).then(([d])=>d);
        const offer = {type:"offer",sdp:"fixture"}, answer = {type:"answer",sdp:"fixture"};
        const invite = () => ask(a,"invite",{receiverId:String(ids[1]),callType:"video",offer});
        const network = (s, peer) => ask(s,"ice-config",{peer:String(peer)});
        assert.equal((await network(other, ids[1])).ok, false);
        assert.ok((await network(a, ids[1])).ok);
        // A late Android socket can join after push and auth recovery, even
        // after another ringing socket drops. Repeated ready is idempotent.
        const before = Date.now();
        const held = await invite();
        assert.ok(held.ok);
        const queued = { callId: held.callId, candidate: { candidate: "early" } };
        assert.ok((await ask(a,"ice",queued)).ok);
        const wake = async () => {
            const phone = await connect(tokens[1]);
            sockets.push(phone);
            const arrivals = [];
            phone.on("call:incoming", data => arrivals.push(data));
            assert.ok((await ask(phone,"ready",{visible:true})).ok);
            assert.ok((await ask(phone,"ready",{visible:true})).ok);
            assert.equal(arrivals.length,1);
            const [item] = arrivals;
            assert.equal(item.callId,held.callId);
            assert.deepEqual(item.offer,offer);
            assert.ok(item.expiresAt >= before + 45000 && item.expiresAt <= Date.now() + 45000);
            return phone;
        };
        (await wake()).disconnect();
        const b = await wake();
        const icePending = event(b,"ice");
        assert.ok((await ask(b,"answer",{callId:held.callId,answer})).ok);
        assert.deepEqual(await icePending,queued);
        assert.ok((await ask(a,"end",{callId:held.callId})).ok);
        const declined = await invite();
        const result = event(a,"ended");
        assert.ok((await ask(b,"end",{callId:declined.callId})).ok);
        assert.equal((await result).reason,"declined");
        assert.equal((await ask(b,"answer",{callId:declined.callId,answer})).ok,false);
        const missed = await invite();
        assert.ok((await ask(a,"end",{callId:missed.callId})).ok);
        const filter = {recipient:ids[1],type:"missed_call",actor:ids[0]};
        for (let i = 0; i < 50 && !await db.collection("notifications").findOne(filter); i++) {
            await new Promise(resolve => setTimeout(resolve,30));
        }
        assert.equal(await db.collection("notifications").countDocuments(filter),1);
        const bTab = await open(1);
        await ask(bTab,"ready",{visible:true});
        const [start, ring1, ring2] = await Promise.all([invite(),event(b,"incoming"),event(bTab,"incoming")]);
        assert.ok(start.ok);
        const callId = start.callId;
        assert.equal(ring1.callId,callId); assert.equal(ring2.callId,callId);
        assert.equal((await ask(aTab,"invite",{receiverId:String(ids[2]),callType:"audio",offer})).ok,false);
        const ice = {callId,candidate:{candidate:"test candidate"}};
        assert.equal((await ask(a,"ice",ice)).ok,true);
        const events = [];
        for (const s of [b,bTab]) s.on("call:ice",() => events.push(s.id));
        const [r1,r2] = await Promise.all([ask(b,"answer",{callId,answer}),ask(bTab,"answer",{callId,answer})]);
        assert.deepEqual([r1.ok,r2.ok].sort(),[false,true]);
        const [winner,loser] = r1.ok ? [b,bTab] : [bTab,b];
        for (const s of [aTab,loser,other]) {
            assert.equal((await ask(s,"end",{callId})).ok,false);
            assert.equal((await ask(s,"ice",ice)).ok,false);
        }
        assert.equal((await network(aTab, ids[1])).ok, false);
        assert.equal((await network(loser, ids[0])).ok, false);
        assert.ok((await network(winner, ids[0])).ok);
        const restart = event(winner,"restart:offer");
        assert.ok((await ask(a,"restart:offer",{callId,offer})).ok);
        assert.equal((await restart).callerId,String(ids[0]));
        assert.deepEqual(events,[winner.id]);
        const closed = event(a,"ended"); winner.disconnect();
        assert.equal((await closed).reason,"disconnected");
        const next = await invite(); assert.ok(next.ok); assert.notEqual(next.callId,callId);
        assert.equal((await ask(a,"end",{callId})).ok,false);
        assert.ok((await ask(loser,"answer",{callId:next.callId,answer})).ok);
        const removed = event(a,"ended");
        assert.equal((await request("/api/safety/blocks/" + ids[0],"PUT",null,tokens[1])).status,204);
        assert.equal((await removed).reason,"removed");
        assert.equal((await invite()).ok,false);
        assert.equal((await network(a,ids[1])).ok,false);
    } finally {
        for (const s of sockets) s.disconnect();
        await db.collection("notifications").deleteMany({recipient:group});
        await db.collection("connections").deleteMany({requester:group});
        await db.collection("devicesessions").deleteMany({userId:group});
        await db.collection("users").deleteMany({_id:group});
    }
};

const { canRingWeb } = require("./notificationSounds");
const { sendCallPush } = require("./mobilePush");
const { randomUUID } = require("node:crypto");

const { readCallIce, issueCallIce } = require("../config/callIce");
const { recordNotification } = require("./notifications");

const validDescription = (item, type) => item?.type === type &&
    typeof item.sdp === "string" && item.sdp.length > 0 && item.sdp.length <= 65536;
const unavailable = { ok: false, message: "Call unavailable. Check the connection and try again." };

module.exports = function callSessions(io, connectedPeers) {
    // This service belongs to the same Socket.IO worker as its authenticated socket IDs.
    const ice = readCallIce(process.env);
    const byUser = new Map();
    const send = (id, event, data) => io.to(id).emit(event, data);
    const recent = new Map();
    function budget(user) {
        const now = Date.now();
        const attempts = (recent.get(user) || []).filter(t => t > now - 60000);
        if (attempts.length >= 6) return false;
        attempts.push(now);
        recent.set(user, attempts);
        setTimeout(() => { if (recent.get(user) === attempts) recent.delete(user); }, 60000).unref();
        return true;
    }
    function alertPhones(call) {
        if (call.winner || call.closed || call.expiresAt <= Date.now()) return;
        // Visibility can be stale after Android suspends the WebView.
        // It can enable a fast path but must never veto a push.
        const foreground = new Map();
        for (const id of call.devices) {
            const data = io.sockets.sockets.get(id)?.data;
            if (data?.nativeRing && data.callForeground && data.identity?.sessionId) {
                foreground.set(String(data.identity.sessionId), id);
            }
        }
        void sendCallPush(call, false, (sessionId, payload) => {
            const id = foreground.get(sessionId);
            if (id && call.devices.has(id)) send(id, "call:ring", payload);
        });
    }
    function silence(call) {
        call.offer = null;
        if (call.notified.size) void sendCallPush(call, true);
    }
    function ring(call, id) {
        if (call.winner || call.closed || call.expiresAt <= Date.now() || call.devices.has(id)) return;
        call.devices.add(id);
        send(id, "call:incoming", { callId: call.id, callerId: call.caller, callType: call.callType,
            offer: call.offer, expiresAt: call.expiresAt });
        const device = io.sockets.sockets.get(id);
        if (!device || device.data.nativeRing || (device.data.identity?.mobile &&
            (!device.data.callForeground || !device.data.inAppRing))) return;
        call.webSound ??= canRingWeb(call.peer, call.caller).catch(() => false);
        void call.webSound.then(allowed => {
            if (allowed && !call.closed && !call.winner && call.devices.has(id) && call.expiresAt > Date.now()) {
                send(id, "call:web-ring", { callId: call.id });
            }
        });
    }
    function close(call, reason) {
        if (byUser.get(call.caller) !== call) return;
        call.closed = true;
        if (!call.winner) silence(call);
        clearTimeout(call.timer);
        byUser.delete(call.caller);
        byUser.delete(call.peer);
        for (const id of [call.origin, ...call.devices]) send(id, "call:ended", { callId: call.id, reason });
        if (!call.winner && ["unanswered", "ended", "disconnected"].includes(reason)) {
            void recordNotification({ io, recipient: call.peer, actor: call.caller, type: "missed_call", target: call.caller, label: call.callType });
        }
    }
    function revoke(user, peer) {
        const call = byUser.get(String(user));
        if (call && [call.caller, call.peer].includes(String(peer))) close(call, "removed");
    }
    function attach(socket) {
        const user = String(socket.userId);
        const lookup = id => {
            const call = byUser.get(user);
            if (!socket.connected || socket.userId !== user || !call || call.id !== id) return null;
            return call.origin === socket.id || call.devices.has(socket.id) ? call : null;
        };
        function leave(reason) {
            const call = byUser.get(user);
            if (!call) return;
            if (call.origin === socket.id || call.winner === socket.id) return close(call, reason);
            // Closing an unanswered tab is not a decline. A replacement
            // socket may still collect the offer until the original deadline.
            if (call.devices.delete(socket.id)) alertPhones(call);
        }
        socket.once("disconnect", () => leave("disconnected"));
        socket.on("callUser", () => socket.emit("actionRejected", { message: "Refresh ChatNOVA to use calling." }));

        // Preserve packet order within a socket while membership queries await MongoDB.
        let sequence = Promise.resolve(), pending = 0;
        function listen(name, handle) {
            socket.on(name, (raw, ack) => {
                const respond = typeof ack === "function" ? ack : () => {};
                if (pending >= 96) return respond(unavailable);
                pending++;
                sequence = sequence.then(async () => {
                    if (!socket.connected || socket.userId !== user) return respond(unavailable);
                    await handle(raw || {}, respond);
                }).catch(() => respond(unavailable)).finally(() => { pending--; });
            });
        }
        listen("call:ready", async ({ visible, nativeRing, inAppRing }, ack) => {
            socket.data.callsReady = true;
            socket.data.callForeground = visible !== false;
            socket.data.nativeRing = nativeRing === true;
            socket.data.inAppRing = inAppRing === true;
            const call = byUser.get(user);
            if (call && call.peer === user && !call.winner && !call.devices.has(socket.id)) {
                if (!await connectedPeers(call.caller, user)) {
                    close(call, "removed");
                    return ack(unavailable);
                }
                if (!socket.connected || socket.userId !== user || byUser.get(user) !== call) return ack(unavailable);
                ring(call, socket.id);
            }
            if (visible === false && call?.peer === user) alertPhones(call);
            ack({ ok: true });
        });
        listen("call:ice-config", async ({ peer }, ack) => {
            if (!socket.data.callsReady || typeof peer !== "string" || !/^[a-f\d]{24}$/.test(peer) ||
                !await connectedPeers(user, peer) || !socket.connected || socket.userId !== user) return ack(unavailable);
            const call = byUser.get(user);
            if (call) {
                const other = call.caller === user ? call.peer : call.caller;
                if (peer !== other || !lookup(call.id)) return ack(unavailable);
            } else {
                if (byUser.has(peer)) return ack(unavailable);
            }
            ack({ ok: true, ...issueCallIce(ice, user) });
        });
        listen("call:invite", async ({ receiverId, callType, offer }, ack) => {
            if (!socket.data.callsReady || typeof receiverId !== "string" || !/^[a-f\d]{24}$/.test(receiverId) ||
                !["audio","video"].includes(callType) || !validDescription(offer, "offer") ||
                !await connectedPeers(user, receiverId) || !socket.connected || socket.userId !== user) return ack(unavailable);
            if (byUser.has(user) || byUser.has(receiverId)) return ack({ok:false, message:"One of the accounts is already in a call."});
            const room = io.sockets.adapter.rooms.get("user:" + receiverId) || [];
            if (!budget(user)) return ack({ ok: false, message: "Too many calls. Try again in a minute." });
            const call = { id: randomUUID(), caller: user, peer: receiverId, callType, origin: socket.id,
                devices: new Set(), notified: new Set(), winner: null, candidates: [],
                offer: { type: "offer", sdp: offer.sdp }, expiresAt: Date.now() + 30000 };
            call.timer = setTimeout(() => close(call, "unanswered"), 30000);
            call.timer.unref();
            byUser.set(user, call); byUser.set(receiverId, call);
            ack({ ok:true, callId:call.id });
            for (const id of room) if (io.sockets.sockets.get(id)?.data.callsReady) ring(call, id);
            alertPhones(call);
        });
        async function allowed(call) {
            if (!call) return false;
            const member = await connectedPeers(call.caller, call.peer);
            if (!member) close(call, "removed");
            return member && lookup(call.id) === call;
        }
        listen("call:answer", async ({ callId, answer }, ack) => {
            const call = lookup(callId);
            if (!call || user !== call.peer || !validDescription(answer,"answer") ||
                !await allowed(call) || call.winner) return ack(unavailable);
            if (Date.now() >= call.expiresAt) { close(call, "unanswered"); return ack(unavailable); }
            call.winner = socket.id;
            silence(call);
            clearTimeout(call.timer);
            for (const id of call.devices) {
                if (id === socket.id) continue;
                call.devices.delete(id);
                send(id, "call:ended", { callId, reason:"answered_elsewhere" });
            }
            ack({ok:true});
            send(call.origin, "call:answered", {callId, answer:{type:"answer", sdp:answer.sdp}});
            for (const candidate of call.candidates) send(socket.id, "call:ice", {callId, candidate});
            call.candidates.length = 0;
        });
        listen("call:ice", async ({ callId, candidate }, ack) => {
            const call = lookup(callId);
            if (!call || (socket.id !== call.origin && socket.id !== call.winner) ||
                typeof candidate?.candidate !== "string" || JSON.stringify(candidate).length > 4096 ||
                !await allowed(call)) return ack(unavailable);
            if (!call.winner) {
                if (call.candidates.length >= 64) return ack(unavailable);
                call.candidates.push(candidate);
            } else send(socket.id === call.origin ? call.winner : call.origin, "call:ice", {callId, candidate});
            ack({ok:true});
        });
        for (const type of ["offer","answer"]) {
            listen("call:restart:" + type, async (data, ack) => {
                const call = lookup(data.callId);
                if (!call?.winner || socket.id !== (type === "offer" ? call.origin : call.winner) ||
                    !validDescription(data[type], type) || !await allowed(call)) return ack(unavailable);
                send(type === "offer" ? call.winner : call.origin, "call:restart:" + type, {
                    callId:call.id, callerId:call.caller, [type]:{type, sdp:data[type].sdp}
                });
                ack({ok:true});
            });
        }
        listen("call:end", async ({callId}, ack) => {
            const call = lookup(callId);
            if (!call) return ack(unavailable);
            if (!call.winner && call.peer === user) close(call, "declined");
            else leave("ended");
            ack({ok:true});
        });
    }
    return {attach, revoke};
};

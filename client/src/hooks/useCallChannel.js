import { useCallback, useEffect, useRef } from "react";
import socket from "../socket";
import { getPushState, subscribePush } from "../android/pushState";
import { hasCallMedia, callMedia } from "../android/callMedia";

export function finishIncoming(id) {
    if (hasCallMedia && id) callMedia.finishIncoming({ id }).catch(() => {});
}

function endRemote(id) {
    if (id) finishIncoming(id);
    if (id && socket.connected) {
        socket.emit("call:end", { callId:id });
    }
}

export default function useCallChannel(userId) {
    const current = useRef(null);
    const handlers = useRef({});
    const setCallHandlers = useCallback(value => { handlers.current = value; }, []);
    const endCall = useCallback(() => {
        endRemote(current.current?.id);
        current.current = null;
    }, []);
    useEffect(() => {
        if (!userId) return;
        const visibility = visible => {
            const inAppRing = hasCallMedia && ["unavailable", "server", "failed", "disabled"].includes(getPushState());
            if (socket.connected) socket.emit("call:ready", { visible, nativeRing: hasCallMedia && !inAppRing, inAppRing });
        };
        const ready = () => visibility(!document.hidden);
        const pause = () => visibility(false);
        const unsubscribe = subscribePush(ready);
        window.addEventListener("chatnova-resume", ready);
        window.addEventListener("chatnova-pause", pause);
        document.addEventListener("visibilitychange", ready);
        const reset = () => { current.current = null; };
        const incoming = data => {
            if (current.current?.id === data.callId) return;
            if (current.current) { endRemote(data.callId); return; }
            current.current = { id:data.callId, peer:data.callerId, ready:false, ice:[] };
            handlers.current.onIncomingCall?.(data);
        };
        const ring = data => {
            if (!hasCallMedia || document.hidden || data?.account !== String(userId) ||
                !data?.callId || current.current?.id !== data.callId || getPushState() !== "enabled") return;
            // The server has already checked the session, quiet hours and muted callers.
            // FCM can arrive before or after this event. Both use the same native call ID.
            callMedia.ringIncoming({ callId: data.callId, account: data.account,
                media: data.media, expiresAt: data.expiresAt }).catch(() => {});
        };
        const active = callback => data => {
            if (data?.callId && current.current?.id === data.callId) handlers.current[callback]?.(data);
        };
        const ended = data => {
            finishIncoming(data.callId);
            if (current.current?.id !== data.callId) return;
            reset();
            handlers.current.onCallEnded?.(data);
        };
        const events = {
            connect:ready, disconnect:reset, "call:incoming":incoming, "call:ring":ring, "call:ended":ended,
            "call:web-ring":active("onWebRing"),
            "call:answered":active("onCallAnswered"), "call:ice":active("onIceCandidate"),
            "call:restart:offer":active("onIceRestartOffer"), "call:restart:answer":active("onIceRestartAnswer")
        };
        for (const [event, fn] of Object.entries(events)) socket.on(event, fn);
        if (socket.connected) ready();
        return () => {
            window.removeEventListener("chatnova-resume", ready);
            window.removeEventListener("chatnova-pause", pause);
            document.removeEventListener("visibilitychange", ready);
            for (const [event, fn] of Object.entries(events)) socket.off(event, fn);
            unsubscribe();
            pause();
            endCall();
        };
    }, [userId, endCall]);

    function prepare(peer, incoming) {
        if (!incoming) current.current = {id:null, peer, ready:false, ice:[]};
        const call = current.current;
        if (!call || call.peer !== peer) throw new Error("This call has ended.");
        call.ice.length = 0;
        return call;
    }

    function confirm(call, type, description, incoming) {
        if (current.current !== call || !socket.connected) return Promise.reject(new Error("Call disconnected."));
        const transport = socket.id;
        const data = incoming ? {callId:call.id, answer:description} :
            {receiverId:call.peer, callType:type, offer:description};
        return new Promise((resolve, reject) => {
            let expired = false;
            const timer = setTimeout(() => {
                expired = true;
                reject(new Error("Call confirmation timed out. Try again."));
            }, 8000);
            socket.emit(incoming ? "call:answer" : "call:invite", data, response => {
                clearTimeout(timer);
                if (expired || current.current !== call || socket.id !== transport) {
                    if (response?.ok && socket.id === transport) endRemote(response.callId || call.id);
                    return reject(new Error("This call has ended."));
                }
                if (!response?.ok) return reject(new Error(response?.message || "Call unavailable."));
                if (!incoming) call.id = response.callId;
                call.ready = true;
                for (const candidate of call.ice) socket.emit("call:ice", {callId:call.id,candidate});
                call.ice.length = 0;
                resolve();
            });
        });
    }
    const sendIceCandidate = useCallback(({targetUserId, candidate}) => {
        const call = current.current;
        if (!socket.connected || !call || call.peer !== targetUserId) return;
        if (call.ready) socket.emit("call:ice", {callId:call.id, candidate});
        else if (call.ice.length < 64) call.ice.push(candidate);
    }, []);
    const restart = useCallback((type, data) => {
        const call = current.current;
        if (socket.connected && call?.ready && call.peer === data.targetUserId) {
            socket.emit("call:restart:" + type, {callId:call.id, [type]:data[type]});
        }
    }, []);
    const sendIceRestartOffer = useCallback(data => restart("offer", data), [restart]);
    const sendIceRestartAnswer = useCallback(data => restart("answer", data), [restart]);
    function cancelAttempt(call) { if (current.current === call) endCall(); }
    return { prepare, confirm, cancelAttempt, sendIceCandidate, sendIceRestartOffer, sendIceRestartAnswer, endCall, setCallHandlers };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { groupRequest } from "../components/groups/groupRequest";
import { cache } from "../cache/client";
import { syncGroupInbox, syncGroupMessages } from "../cache/groups";
import socket from "../socket";
import { loginMarker, readOutbox, writeOutbox } from "../auth/outboxStorage";

const retryWindow = 15 * 60_000;

export default function useSendOutbox(owner, onSaved, history) {
    const [marker] = useState(loginMarker);
    const [items, setItems] = useState(() => readOutbox(owner, marker));
    const queue = useRef(items);
    const attempts = useRef(new Map());
    const active = useRef(false);
    const saved = useRef(onSaved);
    useEffect(() => { saved.current = onSaved; }, [onSaved]);

    const commit = useCallback(next => {
        queue.current = next;
        writeOutbox(owner, marker, next);
        setItems(next);
    }, [owner, marker]);

    const remove = useCallback(id => {
        attempts.current.get(id)?.abort?.();
        attempts.current.delete(id);
        commit(queue.current.filter(item => item.clientMessageId !== id));
    }, [commit]);

    const attempt = useCallback(id => {
        const item = queue.current.find(entry => entry.clientMessageId === id);
        if (!active.current || marker !== loginMarker() || !item || item.state === "blocked" ||
            attempts.current.has(id) || !navigator.onLine || (!item.group && !socket.connected)) return;
        const update = (state, detail) => commit(queue.current.map(entry =>
            entry.clientMessageId === id ? { ...entry, state, detail } : entry));
        if (Date.now() - item.created >= retryWindow) {
            update("blocked", "Retry window ended. Check the conversation."); return;
        }
        if (item.group) {
            const control = new AbortController();
            attempts.current.set(id, control);
            const current = () => active.current && marker === loginMarker() && attempts.current.get(id) === control;
            const { group, membership } = item;
            update("sending", "");
            void (async () => {
                try {
                    const result = await groupRequest("/" + group + "/messages", "POST",
                        { text: item.message, clientMessageId: id, membership, stickerId: item.stickerId, replyTo: item.replyTo },
                        AbortSignal.any([control.signal, AbortSignal.timeout(20000)]));
                    if (!current()) return;
                    if (!result?.id) throw Error("Missing confirmation");
                    syncGroupInbox();
                    // Retain the bubble until a visible thread has caught up.
                    await cache.invalidateQueries({ queryKey: ["group", group, membership] });
                    if (current()) remove(id);
                } catch (error) {
                    if (!current()) return;
                    attempts.current.delete(id);
                    if ([400, 401, 403, 404, 409].includes(error.status)) {
                        update("blocked", "Could not send to this group.");
                        syncGroupMessages(group);
                    } else update("waiting", "Send not confirmed.");
                }
            })();
            return;
        }
        const attemptId = Symbol();
        attempts.current.set(id, attemptId);
        update("sending", "");
        const { receiverId, message, clientMessageId } = item;
        socket.timeout(8000).emit("sendMessageWithAck", { ownerId: owner, receiverId, message, clientMessageId, stickerId: item.stickerId, replyTo: item.replyTo }, (err, reply) => {
            if (!active.current || marker !== loginMarker() || attempts.current.get(id) !== attemptId) return;
            attempts.current.delete(id);
            if (!err && reply?.ok && reply.message?.clientMessageId === id && reply.message.senderId === owner) {
                remove(id);
                saved.current(reply.message);
            } else if (!err && ["invalid", "forbidden", "conflict"].includes(reply?.code)) {
                update("blocked", reply.message || "Cannot send this message.");
            } else {
                update("waiting", "Send not confirmed.");
            }
        });
    }, [owner, marker, commit, remove]);

    useEffect(() => {
        active.current = true;
        const pending = attempts.current;
        const resume = () => { for (const item of [...queue.current]) attempt(item.clientMessageId); };
        const stop = () => {
            for (const task of pending.values()) task.abort?.();
            pending.clear();
        };
        const disconnect = () => {
            stop();
            commit(queue.current.map(item => item.state === "sending" ? { ...item, state: "waiting", detail: "Waiting for connection." } : item));
        };
        const forget = () => { active.current = false; stop(); commit([]); };
        socket.on("connect", resume);
        socket.on("disconnect", disconnect);
        window.addEventListener("chatnova:signed-out", forget);
        window.addEventListener("online", resume);
        window.addEventListener("offline", disconnect);
        window.addEventListener("chatnova-resume", resume);
        resume();
        return () => {
            active.current = false;
            stop();
            window.removeEventListener("online", resume);
            window.removeEventListener("offline", disconnect);
            window.removeEventListener("chatnova-resume", resume);
            socket.off("connect", resume); socket.off("disconnect", disconnect);
            window.removeEventListener("chatnova:signed-out", forget);
        };
    }, [attempt, commit]);

    useEffect(() => {
        const confirmed = new Set(history.filter(m => m.senderId === owner && m.clientMessageId).map(m => m.clientMessageId));
        const next = queue.current.filter(item => !confirmed.has(item.clientMessageId));
        if (next.length !== queue.current.length) {
            for (const id of confirmed) attempts.current.delete(id);
            commit(next);
        }
    }, [history, owner, commit]);

    useEffect(() => {
        if (!items.length) return;
        const deadline = item => item.created + (item.state === "blocked" ? 86400000 : retryWindow);
        const timer = setTimeout(() => {
            const now = Date.now();
            const next = queue.current.filter(item => now < item.created + 86400000).map(item =>
                now >= item.created + retryWindow && item.state !== "blocked" ?
                    { ...item, state: "blocked", detail: "Retry window ended. Check the conversation." } : item);
            commit(next);
        }, Math.max(0, Math.min(...items.map(deadline)) - Date.now()) + 10);
        return () => clearTimeout(timer);
    }, [items, commit]);

    function enqueue(receiverId, message, thread, { replyTo, stickerId } = {}) {
        if (thread && message.length > 4000) return "Use up to 4,000 characters per group message.";
        if (marker !== loginMarker() || !active.current) return "Session changed. Sign in again.";
        if (message.length > 16000) return "Use up to 16,000 characters per message.";
        if (queue.current.length >= 40) return "Resolve pending sends before sending more messages.";
        const created = Date.now();
        const clientMessageId = created + "." + crypto.randomUUID();
        commit([...queue.current, { receiverId, message, clientMessageId, created, replyTo, stickerId,
            ...(thread && { group: thread.id, membership: thread.membership }), state: "waiting", detail: "" }]);
        attempt(clientMessageId);
        return "";
    }

    function forgetPeer(peer) {
        for (const item of queue.current) if (item.receiverId === peer) attempts.current.delete(item.clientMessageId);
        commit(queue.current.filter(item => item.receiverId !== peer));
    }
    return { items, enqueue, retry: attempt, remove, forgetPeer };
}

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { generation, cache } from "../cache/client";
import { syncGroupInbox } from "../cache/groups";
import { recordMessage } from "../cache/chat";
import { rememberSticker } from "../components/media/savedStickers";
import { sendAttachment } from "../components/media/transfer";

// Owned by the signed-in chat screen, independent of the currently open thread.
export function useAttachmentQueue(account) {
    const jobs = useRef(new Map());
    const [items, setItems] = useState([]);
    const resume = useEffectEvent(() => {
        for (const job of jobs.current.values()) {
            if (job.retryOnReconnect) { job.error = ""; job.retryOnReconnect = false; }
        }
        publish();
        void pump();
    });
    useEffect(() => {
        const active = jobs.current;
        setItems([]);
        function stop() {
            for (const job of active.values()) job.abort?.abort();
            active.clear();
        }
        const logout = () => { stop(); setItems([]); };
        const online = () => resume();
        const offline = () => {
            for (const job of active.values()) job.abort?.abort();
            publish();
        };
        window.addEventListener("offline", offline);
        window.addEventListener("online", online);
        window.addEventListener("chatnova:signed-out", logout);
        return () => {
            window.removeEventListener("online", online);
            window.removeEventListener("offline", offline);
            window.removeEventListener("chatnova:signed-out", logout);
            stop();
        };
    }, [account]);

    // Drop even offline jobs when the server no longer accepts the original ID.
    useEffect(() => {
        if (!items.length) return;
        const expires = item => Date.parse(item.createdAt) + 15 * 60000;
        const deadline = Math.min(...items.map(expires));
        const timer = setTimeout(() => {
            for (const item of items) {
                if (jobs.current.has(item.key) && expires(item) <= Date.now()) item.remove();
            }
        }, Math.max(1, deadline - Date.now() + 1));
        return () => clearTimeout(timer);
    }, [items]);
    const publish = () => setItems([...jobs.current.values()].map(job => ({ ...job, waiting: !navigator.onLine })));
    function drop(job) {
        job.abort?.abort();
        jobs.current.delete(job.key);
        publish();
    }
    async function pump() {
        if (!navigator.onLine) return;
        const queue = [...jobs.current.values()];
        if (queue.some(item => item.abort)) return;
        const job = queue.find(item => !item.error);
        if (!job) return;
        const abort = new AbortController();
        job.abort = abort;
        const { key, peer, thread, kind, blob } = job;
        const valid = () => jobs.current.has(key) && generation() === job.epoch;
        try {
            if (!valid()) return;
            const data = await sendAttachment(kind, peer, key, blob,
                AbortSignal.any([abort.signal, AbortSignal.timeout(90000)]), thread, job.replyTo);
            if (!valid()) return;
            if (thread) {
                if (!data.id) throw new Error("Upload unconfirmed.");
                syncGroupInbox();
                await cache.invalidateQueries({ queryKey: ["group", thread.id] });
            } else {
                if (!data.message?._id) throw new Error("Upload unconfirmed.");
                recordMessage(data.message, false);
            }
            jobs.current.delete(key);
            // Local storage may be full. Never retry a confirmed send because of it.
            if (kind === "sticker") {
                void rememberSticker(account, blob).catch(() => {
                    if (generation() === job.epoch) window.dispatchEvent(new Event("chatnova:sticker-save-failed"));
                });
            }
        } catch (error) {
            if (valid() && !abort.signal.aborted) {
                job.retryOnReconnect = !error.status;
                job.error = error.status ? error.message : "Couldn’t confirm upload.";
            }
        } finally {
            if (jobs.current.has(key) && !valid()) jobs.current.delete(key);
            job.abort = null;
            if (generation() === job.epoch) { publish(); void pump(); }
        }
    }
    function enqueue({ peer, thread, kind, blob, replyTo }) {
        if (!account || jobs.current.size >= 8) throw new Error("Finish or discard a pending upload first.");
        const key = Date.now() + "." + crypto.randomUUID();
        const job = { key, peer, thread, kind, blob, replyTo, createdAt: new Date().toISOString(), epoch: generation(),
            retry: () => { job.error = ""; publish(); void pump(); }, remove: () => drop(job) };
        jobs.current.set(key, job);
        publish();
        void pump();
    }
    function forget(peer) {
        for (const job of jobs.current.values()) if (job.peer === peer) drop(job);
        void pump();
    }
    return { items, enqueue, forget };
}

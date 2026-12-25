import { useEffect } from "react";
import { cache, denied, forgetPeer, generation, threadKey } from "../cache/client";
import { live } from "../cache/chat";
import { groupKey, groupRows } from "../cache/groupHistory";
import { preloader } from "../cache/preload";
import { warmMedia } from "../cache/useMedia";
import { authFetch } from "../auth/webSession";
import { privateQuery } from "../components/social/usePrivateRead";
import { historyOptions, groupRequest } from "../components/groups/groupRequest";
import { threadOptions } from "./useThreadHistory";

const schedule = preloader(2);
const attachments = preloader(2);

function recent(messages, id, thread, session) {
    for (const row of messages.slice(-10).reverse()) {
        if (!row.photo && !row.voiceMs) continue;
        const mid = row._id || row.id;
        const key = thread ? ["media", "group", id, thread.membership, mid] : ["media", "chat", id, mid];
        const path = thread ? "/api/groups/" + id + "/messages/" + mid + "/attachment"
            : "/api/messages/" + (row.voiceMs ? "voice/" : "photos/") + mid;
        attachments(key.join("/"), async () => {
            if (session !== generation() || !navigator.onLine) return;
            const data = cache.getQueryData(thread ? groupKey(thread) : threadKey(id));
            const rows = thread ? groupRows(data, performance.now()) : data?.messages?.filter(m => live(m));
            if (!rows?.some(m => (m._id || m.id) === mid)) return;
            await warmMedia(key, signal => authFetch((import.meta.env.VITE_API_URL || "") + path,
                { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), cache: "no-store" }));
        });
    }
}
function preload(key, priority) {
    const session = generation();
    const [kind, id] = key.split(":");
    return schedule(key, async () => {
        if (session !== generation() || !navigator.onLine) return;
        if (kind === "dm") {
            await cache.prefetchQuery(threadOptions(id));
            if (session !== generation()) return;
            const state = cache.getQueryState(threadKey(id));
            if (denied(state?.error)) return forgetPeer(id);
            if (state?.data) recent(state.data.messages.filter(m => live(m)), id, null, session);
        } else {
            const detail = privateQuery(["groups", "detail", id], signal => groupRequest("/" + id, "GET", null, signal));
            await cache.prefetchQuery(detail);
            const group = cache.getQueryData(detail.queryKey);
            if (!group || group.unavailable || group.role === "invited" || generation() !== session) return;
            const thread = { id, membership: group.seatId || id };
            await cache.prefetchInfiniteQuery(historyOptions(thread));
            const state = cache.getQueryState(groupKey(thread));
            if (session === generation() && !state?.error) recent(groupRows(state?.data, performance.now()), id, thread, session);
        }
    }, priority);
}
const scheduled = new WeakSet();
export function warmScrolledRows(container) {
    if (scheduled.has(container)) return;
    scheduled.add(container);
    requestAnimationFrame(() => {
        scheduled.delete(container);
        if (container.isConnected) warmEdges(container);
    });
}
function warmEdges(container) {
    const { top, bottom, left } = container.getBoundingClientRect();
    const x = left + 30;
    for (const y of [top + 20, bottom - 20]) {
        const row = document.elementFromPoint(x, y)?.closest(".inbox-row");
        if (!row || !container.contains(row) || row.hasAttribute("aria-haspopup")) continue;
        if (row.dataset.peer) preload("dm:" + row.dataset.peer, true);
        if (row.dataset.group) preload("group:" + row.dataset.group, true);
    }
}
export function useInboxPreload(rows) {
    const top = rows.filter(row => row.group?.role !== "invited").slice(0, 8).map(row => row.key).join(",");
    useEffect(() => {
        if (!top) return;
        let cancel = [];
        function run() {
            cancel.forEach(stop => stop());
            cancel = top.split(",").map(key => preload(key, false));
        }
        run();
        window.addEventListener("online", run);
        return () => { window.removeEventListener("online", run); cancel.forEach(stop => stop()); };
    }, [top]);
    return key => { preload(key, true); };
}

import { useEffect, useState } from "react";
import { useMutationState } from "@tanstack/react-query";
import { usePrivateRead, privateQuery } from "./usePrivateRead";
import { storiesApi } from "./postsApi";
import { cache, generation } from "../../cache/client";
import { warmMedia } from "../../cache/useMedia";
import { preloader } from "../../cache/preload";

const enqueue = preloader(3);
export function useStoryPreload(ids, priority = false) {
    const signature = ids.join(",");
    useEffect(() => {
        if (!signature || !navigator.onLine) return;
        const session = generation();
        const keys = signature.split(",");
        // Priority jobs go to the head of the queue.
        if (priority) keys.reverse();
        const cancel = keys.map(id => enqueue(id, async () => {
            if (generation() !== session) return;
            const options = privateQuery(["stories", id], storyRead(id));
            await cache.prefetchQuery(options);
            const row = cache.getQueryData(options.queryKey)?.rows?.[0];
            if (generation() !== session || !row || row.until <= performance.now()) return;
            await warmMedia(["media", "story", id], signal => storiesApi(id + "/photo", { signal }), true);
        }, priority));
        return () => cancel.forEach(stop => stop());
    }, [signature, priority]);
}

// Use server time and a monotonic local deadline, including request latency.
function storyRead(path) {
    return async (signal) => {
        const started = performance.now();
        const strip = path === "?strip=1";
        const rows = [];
        let next;
        do {
            const url = next ? path + "&before=" + encodeURIComponent(next) : path;
            // Each cursor has its own validator. Never reuse a strip-wide ETag.
            const res = await storiesApi(url, { signal: strip ? AbortSignal.any([signal]) : signal });
            const data = await res.json();
            for (const item of data.items || [data.item]) {
                rows.push({ ...item, until: started + Date.parse(item.expiresAt) - data.serverTime });
            }
            next = data.next;
        } while (strip && next);
        return { rows, next };
    };
}

export function useStories(path) {
    const read = storyRead(path);
    const [result, refresh] = usePrivateRead(["stories", path], read);
    const [, tick] = useState(0);
    const deletes = useMutationState({
        filters: { mutationKey: ["story-delete", generation()] },
        select: mutation => ({ id: mutation.state.variables, status: mutation.state.status })
    });
    const deleting = new Set(deletes.filter(d => d.status === "pending").map(d => d.id));
    const rows = result?.value?.rows.filter(item => item.until > performance.now() && !deleting.has(item._id));
    const deadline = rows?.length ? Math.min(...rows.map((item) => item.until)) : null;
    useEffect(() => {
        if (deadline === null) return;
        let timer;
        function expire() {
            const remaining = deadline - performance.now();
            if (remaining > 0) timer = setTimeout(expire, Math.ceil(remaining));
            else tick((n) => n + 1);
        }
        expire();
        return () => clearTimeout(timer);
    }, [deadline]);
    return {
        rows,
        next: result?.value?.next,
        deletionError: deletes.at(-1)?.status === "error",
        unavailable: result?.status === 404 || result?.status === 410 || result?.status === 403,
        retry: result?.retry,
        refresh,
        message: result?.message || (navigator.onLine ? "Loading stories…" : "Reconnect to view stories.")
    };
}

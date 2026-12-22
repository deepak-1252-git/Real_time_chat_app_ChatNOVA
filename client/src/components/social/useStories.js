import { useEffect, useState, useCallback } from "react";
import { usePrivateRead } from "./usePrivateRead";
import { storiesApi } from "./postsApi";

// Use server time and a monotonic local deadline, including request latency.
export function useStories(path) {
    const read = useCallback(
        async (signal) => {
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
        },
        [path]
    );
    const single = /^[a-f0-9]{24}$/i.test(path);
    const [result, refresh] = usePrivateRead(["stories", path], read, { freshOnOpen: single });
    const [, tick] = useState(0);
    const rows = result?.value?.rows.filter((item) => item.until > performance.now());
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
        unavailable: result?.status === 404 || result?.status === 410 || result?.status === 403,
        retry: result?.retry,
        refresh,
        message: result?.message || (navigator.onLine ? "Loading stories…" : "Reconnect to view stories.")
    };
}

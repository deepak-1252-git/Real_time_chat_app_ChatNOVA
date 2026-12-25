import { useEffect, useLayoutEffect, useState } from "react";
import { cache, phoneCache, denied, trimMedia } from "./client";
import { useQuery } from "@tanstack/react-query";

export function mediaQuery(queryKey, load) {
    const post = queryKey[1] === "post" ? queryKey[2] : null;
    return {
        queryKey, staleTime: Infinity, gcTime: 180000,
        queryFn: async ({ signal }) => {
            const response = await load(signal);
            if (!response.ok) throw Object.assign(new Error("Attachment unavailable."), { status: response.status });
            const blob = await response.blob();
            if (phoneCache && post && !signal.aborted) void phoneCache.photo(post, blob).catch(() => {});
            return blob;
        }
    };
}

// Reuse the same object URL for decode and display. Keep only a few decoded
// slides resident. Query eviction releases unused URLs, including on logout.
const warm = new Map();
function release(blob) {
    const item = warm.get(blob);
    if (!item) return;
    warm.delete(blob);
    if (!item.users) URL.revokeObjectURL(item.url);
}
cache.getQueryCache().subscribe(({ type, query }) => {
    if (type === "removed" && query.queryKey[0] === "media") release(query.state.data);
});
export async function warmMedia(queryKey, load, decode = false) {
    await cache.prefetchQuery(mediaQuery(queryKey, load));
    trimMedia();
    const blob = cache.getQueryData(queryKey);
    if (!blob || !decode || warm.has(blob)) return;
    const url = URL.createObjectURL(blob);
    const image = new Image();
    warm.set(blob, { url, image, users: 0 });
    while (warm.size > 5) release(warm.keys().next().value);
    image.src = url;
    try { await image.decode(); } catch { release(blob); }
}

// Share bytes, not blob URLs. A mounted viewer can release its URL without breaking another.
export function useMedia(queryKey, load, automatic = true) {
    const post = queryKey[1] === "post" ? queryKey[2] : null;
    const [preview, setPreview] = useState(null);
    const { data, error, isFetching, refetch } = useQuery({
        ...mediaQuery(queryKey, load), enabled: automatic
    });
    useEffect(() => {
        if (!phoneCache || !post || data || denied(error)) return;
        let cancelled = false;
        phoneCache.photo(post).then(blob => {
            if (!cancelled && blob) setPreview({ post, blob });
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [post, data, error]);
    const image = data || (post && preview?.post === post && !denied(error) ? preview.blob : null);
    const [source, setSource] = useState(null);
    useLayoutEffect(() => {
        if (!image) return;
        const entry = warm.get(image);
        if (entry) entry.users++;
        const url = entry?.url || URL.createObjectURL(image);
        setSource({ image, url });
        return () => {
            if (!entry || (--entry.users === 0 && warm.get(image) !== entry)) URL.revokeObjectURL(url);
        };
    }, [image]);
    return { blob: data, url: source && source.image === image ? source.url : "", busy: isFetching,
        error: !image && error?.message, open: () => refetch({ cancelRefetch: false }) };
}

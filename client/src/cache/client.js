import { QueryClient } from "@tanstack/react-query";

// Web is memory-only. The Android entry point installs its private preview store.
export let phoneCache;
export function attachPhoneCache(storage) { phoneCache = storage; }
export const cache = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000, gcTime: 5 * 60_000, retry: false,
            refetchOnWindowFocus: true, refetchOnReconnect: false
        }
    }
});
let epoch = 0;
export const generation = () => epoch;
export function clearSessionCache() {
    // Optional disk storage must never block auth cleanup or query cancellation.
    try { phoneCache?.clear(true); }
    catch { phoneCache = undefined; }
    epoch++;
    cache.clear();
}

export const refresh = (...queryKey) => cache.invalidateQueries({ queryKey }, { cancelRefetch: false });
export function discard(filter) {
    // removeQueries alone leaves mounted observers holding the old result.
    cache.removeQueries({ ...filter, type: "inactive" });
    return cache.resetQueries({ ...filter, type: "active" });
}
export const denied = error => [401, 403, 404, 410].includes(error?.status);
export const httpError = (response, message) => Object.assign(new Error(message), { status: response.status });

export const social = new Set(["profile", "posts", "post", "feed", "saved", "stories", "comments", "intro", "activity"]);
export const postLists = new Set(["posts", "feed", "saved"]);
export const threadKey = id => ["thread", String(id)];
export function forgetPeer(id) {
    const peer = String(id);
    phoneCache?.forgetHistory("thread", peer);
    cache.removeQueries({ queryKey: threadKey(peer) });
    cache.removeQueries({ queryKey: ["media", "chat", peer] });
    for (const field of ["unreadCounts", "lastMessages"]) {
        cache.setQueryData(["inbox"], data => {
            if (!data?.[field] || !Object.hasOwn(data[field], peer)) return data;
            const next = { ...data[field] };
            delete next[peer];
            return { ...data, etag: null, [field]: next };
        });
    }
}

export function clearPrivateViews() {
    phoneCache?.clear();
    // Cancel any pre-revocation reads before mounted views fetch again.
    // Keep the contact rows mounted until the refreshed list arrives.
    // A temporary empty list would drop pending sends to unrelated peers.
    cache.cancelQueries({ queryKey: ["connections"] });
    refresh("connections");
    refresh("me");
    discard({ predicate: q => !["me", "connections"].includes(q.queryKey[0]) });
}

export function revokeSocial() {
    discard({ predicate: ({ queryKey: [area, kind] }) =>
        (social.has(area) && !(area === "intro" && kind === "me")) ||
        (area === "media" && kind !== "chat") });
}

export function removeContent(kind, id) {
    const story = kind === "story";
    if (!story && kind === "post") phoneCache?.forgetPost(id);
    cache.removeQueries({ queryKey: ["media", kind, id] });
    // Preserve the loaded grid and its scroll position after a confirmed
    // removal. A page reset would collapse all rows and scroll back to the top.
    if (!story && id) {
        const grids = { predicate: ({ queryKey: [area, , mode], state }) =>
            area === "posts" && mode === "scroll" && !!state.data?.pages };
        cache.cancelQueries(grids);
        cache.setQueriesData(grids, data => ({
            ...data, pages: data.pages.map(page => ({
                ...page, items: page.items.filter(item => item._id !== id)
            }))
        }));
        cache.invalidateQueries(grids);
    }
    const affected = { predicate: ({ queryKey: [area, key], state: { data } }) =>
        story ? area === "stories" :
            (postLists.has(area) && (!data || (data.pages || [data]).some(page => page.items?.some(row => row._id === id)))) ||
            (["post", "comments"].includes(area) && key === id) || area === "activity" };
    discard(affected);
}

export function updatePost(id, changes) {
    const patchPost = post => ({ ...post, ...(typeof changes === "function" ? changes(post) : changes) });
    cache.setQueriesData({ predicate: q => postLists.has(q.queryKey[0]) || q.queryKey[0] === "post" }, data => {
        if (data?.post?._id === id) return { ...data, etag: null, post: patchPost(data.post) };
        function patch(page) {
            if (!page?.items?.some(item => item._id === id)) return page;
            return { ...page, etag: null, items: page.items.map(item => item._id === id ? patchPost(item) : item) };
        }
        return data?.pages ? { ...data, pages: data.pages.map(patch) } : patch(data);
    });
}

// Retain at most 24 MiB of closed attachments. An open viewer owns its live URL.
const budget = 24 * 1024 * 1024;
export function trimMedia() {
    const unused = cache.getQueryCache().findAll({ queryKey: ["media"], predicate: q => !q.getObserversCount() })
        .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
    let bytes = 0;
    for (const query of unused) {
        bytes += query.state.data?.size || 0;
        if (bytes > budget) cache.removeQueries({ queryKey: query.queryKey, exact: true });
    }
}
cache.getQueryCache().subscribe(event => {
    if (event.query.queryKey[0] === "media" && event.type === "observerRemoved") queueMicrotask(trimMedia);
});

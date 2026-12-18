import { QueryClient } from "@tanstack/react-query";

// One in-memory namespace per authenticated session. No query data is persisted.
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

export function revokeSocial() {
    discard({ predicate: ({ queryKey: [area, kind] }) =>
        (social.has(area) && !(area === "intro" && kind === "me")) ||
        (area === "media" && kind !== "chat") });
}

export function removeContent(kind, id) {
    const story = kind === "story";
    cache.removeQueries({ queryKey: ["media", kind, id] });
    const affected = { predicate: ({ queryKey: [area, key], state: { data } }) =>
        story ? area === "stories" :
            (postLists.has(area) && (!data || data.items?.some(row => row._id === id))) ||
            (["post", "comments"].includes(area) && key === id) || area === "activity" };
    discard(affected);
}

export function updatePost(id, changes) {
    cache.setQueriesData({ predicate: q => postLists.has(q.queryKey[0]) || q.queryKey[0] === "post" }, data => {
        if (data?.post?._id === id) return { ...data, etag: null, post: { ...data.post, ...changes } };
        if (!data?.items?.some(item => item._id === id)) return data;
        return { ...data, etag: null, items: data.items.map(item => item._id === id ? { ...item, ...changes } : item) };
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

import { authFetch } from "../../auth/webSession";

async function socialRequest(path, options) {
    const base = import.meta.env.VITE_API_URL || "";
    const response = await authFetch(base + "/api/v1/" + path, { cache: "no-store", ...options });
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const error = new Error(body.message || "Could not reach posts.");
        error.status = response.status;
        throw error;
    }
    return response;
}

export function storiesApi(path, options = {}) {
    return socialRequest("stories/" + path, options);
}

export function postsApi(path, options = {}) {
    return socialRequest("posts/" + path, options);
}

// A list request already in flight when a tap completes may still return the old reaction.
async function reactionPage(path, query, signal) {
    const readAt = performance.now();
    query.set("include", "likes");
    query.set("saved", "me");
    const response = await socialRequest(path + "?" + query, { signal });
    return { ...await response.json(), readAt };
}

export function followingFeed(query, signal) {
    return reactionPage("feed", query, signal);
}

export function profilePostPage(owner, before, signal) {
    const query = new URLSearchParams();
    if (before) query.set("before", before);
    return reactionPage("posts/by/" + encodeURIComponent(owner), query, signal);
}

export async function savedPostPage(before, signal) {
    const readAt = performance.now();
    const query = before ? "?" + new URLSearchParams({ before }) : "";
    const response = await postsApi("saved" + query, { signal });
    return { ...await response.json(), readAt };
}

export async function postActionState(path, method, signal) {
    const attempt = new AbortController();
    const cancel = () => attempt.abort();
    if (signal.aborted) cancel();
    signal.addEventListener("abort", cancel, { once: true });
    const timer = window.setTimeout(cancel, 8000);
    try {
        const response = await postsApi(path, { method, signal: attempt.signal });
        return await response.json();
    } finally {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
    }
}

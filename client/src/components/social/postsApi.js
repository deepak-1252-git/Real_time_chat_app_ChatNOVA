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

export function postsApi(path, options = {}) {
    return socialRequest("posts/" + path, options);
}

// A list request already in flight when a tap completes may still return the old reaction.
async function reactionPage(path, query, signal) {
    const readAt = performance.now();
    query.set("include", "likes");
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

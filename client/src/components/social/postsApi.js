import { refresh, removeContent, updatePost, generation } from "../../cache/client";
import { snapshotFetch } from "../../cache/conditional";

async function socialRequest(path, options) {
    const session = generation();
    const base = import.meta.env.VITE_API_URL || "";
    const response = await snapshotFetch(base + "/api/v1/" + path, { cache: "no-store", ...options });
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const error = new Error(body.message || "Could not reach posts.");
        error.status = response.status;
        throw error;
    }
    if (generation() === session && options?.method && options.method !== "GET") {
        const [resource, id, action] = path.split("/");
        const story = resource === "stories";
        if (action === "audience" && options.method === "PUT") {
            updatePost(id, { audience: "everyone" });
            refresh("feed");
            refresh("posts", "me");
        } else if (action === "comments") {
            // Publishing patches the first page and revalidates after reading the response.
            if (options.method !== "POST" || path.endsWith("/reports")) refresh("comments", id);
            refresh("activity");
        } else if (!action && options.method === "DELETE") {
            removeContent(story ? "story" : "post", id);
            if (!story) refresh("profile", "me");
        } else if (!action && options.method === "POST" && id !== "publish-key") {
            if (story) refresh("stories");
            else { refresh("posts", "me"); refresh("feed"); refresh("profile", "me"); }
        }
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
    query.set("limit", path === "feed" ? "6" : "20");
    query.set("counts", "1");
    query.set("include", "likes");
    query.set("byline", "1");
    query.set("saved", "me");
    const response = await socialRequest(path + "?" + query, { signal });
    return { ...await response.json(), readAt };
}

export function communityFeed(query, signal) {
    return reactionPage("feed", query, signal);
}

export function profilePostPage(owner, before, signal) {
    const query = new URLSearchParams();
    if (before) query.set("before", before);
    return reactionPage("posts/by/" + encodeURIComponent(owner), query, signal);
}

export async function savedPostPage(before, signal) {
    const readAt = performance.now();
    const query = new URLSearchParams({ include: "likes", byline: "1" });
    if (before) query.set("before", before);
    const response = await postsApi("saved?" + query, { signal });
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

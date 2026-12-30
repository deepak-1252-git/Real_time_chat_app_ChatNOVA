
import { useInfiniteQuery } from "@tanstack/react-query";
import { cache, denied, generation } from "../../cache/client";
import { warmMedia } from "../../cache/useMedia";
import { communityFeed, postsApi, profilePostPage } from "./postsApi";

function pageOptions(owner, enabled = true) {
    const key = owner ? ["posts", owner, "scroll"] : ["feed", "scroll"];
    return {
        queryKey: key, enabled, initialPageParam: null,
        queryFn: ({ pageParam, signal }) => {
            const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
            if (owner) return profilePostPage(owner, pageParam?.before, timeout);
            const anchor = pageParam?.anchor || cache.getQueryData(key)?.pages[0]?.anchor;
            const params = new URLSearchParams();
            if (anchor) params.set("anchor", anchor);
            if (pageParam) params.set("before", pageParam.before);
            return communityFeed(params, timeout);
        },
        getNextPageParam: page => page.next ? { before: page.next, anchor: page.anchor } : undefined
    };
}

export async function warmFeed() {
    const key = ["feed", "scroll"];
    const session = generation();
    if (cache.getQueryData(key) || !navigator.onLine || document.hidden || navigator.connection?.saveData) return;
    await cache.prefetchInfiniteQuery(pageOptions(null));
    if (session !== generation() || document.hidden) return;
    const posts = cache.getQueryData(key)?.pages[0]?.items || [];
    await Promise.all(posts.slice(0, 2).map(post => warmMedia(["media", "post", post._id],
        signal => postsApi(post._id + "/photo", { signal }), true)));
}

export function usePostPages(owner, enabled = true) {
    const options = pageOptions(owner, enabled);
    const query = useInfiniteQuery(options);
    const seen = new Set(), entries = [];
    const pages = denied(query.error) ? [] : query.data?.pages || [];
    for (const page of pages) for (const post of page.items) {
        if (seen.has(post._id)) continue;
        seen.add(post._id);
        entries.push({ post, readAt: page.readAt });
    }
    return {
        entries, empty: pages.length > 0 && !entries.length,
        hasNew: pages[0]?.hasNew, more: query.hasNextPage,
        busy: query.isFetching, error: query.isError, offline: query.isPaused,
        next: () => query.fetchNextPage({ cancelRefetch: false }),
        refresh: () => query.refetch(),
        restart: () => cache.resetQueries({ queryKey: options.queryKey, exact: true })
    };
}

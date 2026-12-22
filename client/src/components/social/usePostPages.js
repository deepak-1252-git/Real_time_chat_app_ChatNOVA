
import { useInfiniteQuery } from "@tanstack/react-query";
import { cache, denied } from "../../cache/client";
import { communityFeed, profilePostPage } from "./postsApi";

export function usePostPages(owner, enabled = true) {
    const key = owner ? ["posts", owner, "scroll"] : ["feed", "scroll"];
    const query = useInfiniteQuery({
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
    });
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
        restart: () => cache.resetQueries({ queryKey: key, exact: true })
    };
}

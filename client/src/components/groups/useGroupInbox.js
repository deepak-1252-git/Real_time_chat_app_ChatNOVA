import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { loadGroupPage } from "./groupRequest";
import { denied } from "../../cache/client";
import { groupInboxKey, syncGroupInbox } from "../../cache/groups";

export function useGroupInbox() {
    const { data, error, refetch, hasNextPage, fetchNextPage, isFetching } = useInfiniteQuery({
        queryKey: groupInboxKey, initialPageParam: "", queryFn: loadGroupPage, getNextPageParam: page => page.next
    });
    // Groups are paged by creation ID but displayed by last activity. Fetch
    // remaining pages serially so older groups are searchable and sortable.
    useEffect(() => {
        if (hasNextPage && !isFetching && !error) void fetchNextPage({ cancelRefetch: false });
    }, [hasNextPage, isFetching, error, fetchNextPage]);
    const [, tick] = useState(0);
    const now = performance.now();
    let deadline = Infinity;
    let total = 0;
    const rows = [];
    const seen = new Set();
    for (const page of (denied(error) ? [] : data?.pages || [])) {
        for (const row of page.groups) {
            // An event may bring an older group into view before we page to it.
            if (seen.has(row.id)) continue;
            seen.add(row.id);
            const last = row.until > now ? row.last : null;
            const unread = last && row.badgeUntil > now ? row.unread : 0;
            if (last) deadline = Math.min(deadline, row.until);
            if (unread) deadline = Math.min(deadline, row.badgeUntil);
            total += unread;
            rows.push({ ...row, last, unread });
        }
    }
    // One wake-up for the earliest expiring preview or badge, no polling.
    useEffect(() => {
        if (!Number.isFinite(deadline)) return;
        const timer = setTimeout(() => {
            tick(n => n + 1);
            syncGroupInbox();
        }, Math.max(1, deadline - performance.now() + 1));
        return () => clearTimeout(timer);
    }, [deadline]);
    rows.sort((a, b) => (Date.parse(b.last?.createdAt) || 0) - (Date.parse(a.last?.createdAt) || 0));
    return { rows, total, error, retry: () => refetch(), more: hasNextPage, busy: isFetching,
        loadMore: () => fetchNextPage({ cancelRefetch: false }) };
}

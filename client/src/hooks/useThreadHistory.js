import { chatLifetime } from "../cache/chatRetention.js";
import { readJSON } from "../cache/conditional";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authFetch } from "../auth/webSession";
import { cache, denied, generation, httpError, threadKey } from "../cache/client";
import { expireChats, live, mergePage } from "../cache/chat";

const empty = [];
async function fetchPage(peer, query, signal) {
    const url = (import.meta.env.VITE_API_URL || "") + "/api/messages/" + peer + query;
    const response = await authFetch(url, { signal });
    if (!response.ok) throw httpError(response, "History unavailable");
    const page = await response.json();
    if (!page.success || !Array.isArray(page.messages)) throw new Error("Invalid history");
    return page;
}

export function threadOptions(peer) {
    return {
        queryKey: threadKey(peer), staleTime: Infinity,
        queryFn: async ({ signal, queryKey }) => {
            const start = cache.getQueryData(queryKey);
            const query = start?.sync ? "?since=" + encodeURIComponent(start.sync) : "";
            const page = await fetchPage(peer, query, AbortSignal.any([signal, AbortSignal.timeout(15000)]));
            return mergePage(start, cache.getQueryData(queryKey), page);
        }
    };
}

export function useThreadHistory(peer, onForbidden) {
    const key = threadKey(peer);
    const forbidden = useRef(onForbidden);
    useEffect(() => { forbidden.current = onForbidden; }, [onForbidden]);
    const { data, isError, error, refetch } = useQuery({ ...threadOptions(peer), enabled: Boolean(peer) });
    useEffect(() => {
        if (peer && denied(error)) forbidden.current(peer);
    }, [peer, error]);
    const older = useRef(null);
    const [pager, setPager] = useState("idle");
    useEffect(() => {
        setPager("idle");
        return () => {
            older.current?.abort();
            older.current = null;
        };
    }, [peer]);

    async function loadOlder() {
        if (!peer || !data?.cursor || older.current) return;
        const request = new AbortController();
        const session = generation();
        const valid = () => !request.signal.aborted && generation() === session;
        older.current = request;
        setPager("loading");
        try {
            const result = await fetchPage(peer, "?before=" + encodeURIComponent(data.cursor), request.signal);
            if (!valid()) return;
            cache.setQueryData(key, current => current?.cursor === data.cursor
                ? mergePage(data, current, result, true) : current);
            setPager("idle");
        } catch (error) {
            if (!valid()) return;
            if (denied(error)) forbidden.current(peer);
            else setPager("error");
        } finally {
            if (older.current === request) older.current = null;
        }
    }
    const rows = denied(error) ? empty : data?.messages || empty;
    return {
        messages: rows.length && !live(rows[0]) ? rows.filter(item => live(item)) : rows,
        historyState: !peer ? "ready" : isError ? "error" : data ? "ready" : "loading",
        retryHistory: () => refetch(),
        pagination: { cursor: data?.cursor, state: pager, loadOlder }
    };
}

export function useInbox(activePeer) {
    const result = useQuery({
        queryKey: ["inbox"], staleTime: Infinity,
        queryFn: async ({ signal, queryKey }) => {
            const start = cache.getQueryData(queryKey);
            const body = await readJSON((import.meta.env.VITE_API_URL || "") + "/api/messages/unread", signal, start);
            if (body === start) return cache.getQueryData(queryKey) || start;
            const unreadCounts = body.unreadCounts || {};
            const lastMessages = body.lastMessages || {};
            const current = cache.getQueryData(queryKey);
            if (current && current !== start) {
                for (const [id, item] of Object.entries(current.lastMessages)) {
                    if (item !== start?.lastMessages[id] && (!lastMessages[id] || item.createdAt >= lastMessages[id].createdAt)) {
                        lastMessages[id] = item;
                        unreadCounts[id] = current.unreadCounts[id] || 0;
                    }
                }
            }
            if (activePeer.current) delete unreadCounts[activePeer.current];
            return { lastMessages, unreadCounts, etag: current === start ? body.etag : null };
        }
    });
    return {
        lastMessages: result.data?.lastMessages || {}, unreadCounts: result.data?.unreadCounts || {},
        inboxReady: Boolean(result.data) && !result.isError && !result.isFetching,
        summaryError: result.isError ? "Could not refresh the inbox." : "",
        retryInbox: () => result.refetch()
    };
}

export function useMessageExpiry(messages, previews) {
    useEffect(() => {
        const dates = [...messages, ...Object.values(previews)].map(item => Date.parse(item.createdAt));
        if (!dates.length) return;
        const expiry = dates.reduce((a, b) => Math.min(a, b)) + chatLifetime;
        const timer = setTimeout(() => expireChats(), Math.max(0, expiry - Date.now()) + 5);
        return () => clearTimeout(timer);
    }, [messages, previews]);
}

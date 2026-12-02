import { useEffect, useRef, useState } from "react";
import { authFetch } from "../auth/webSession";

export function mergeMessages(existing, incoming) {
    const byId = new Map(incoming.map(message => [message._id, message]));
    // Socket events may carry a more recent read receipt or reaction than a page in flight.
    for (const message of existing) byId.set(message._id, message);
    const cutoff = Date.now() - 86400000;
    return [...byId.values()].filter(message => Date.parse(message.createdAt) > cutoff)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a._id.localeCompare(b._id));
}

export function useThreadHistory({ peer, activePeer, retry, setMessages, setHistoryState, onForbidden }) {
    const [page, setPage] = useState({ cursor: null, state: "idle" });
    const session = useRef(null);
    const forbidden = useRef(onForbidden);
    useEffect(() => { forbidden.current = onForbidden; }, [onForbidden]);

    async function fetchPage(view, older) {
        const controller = new AbortController();
        view.request = controller;
        const valid = () => !controller.signal.aborted && session.current === view && activePeer.current === view.peer;
        if (older) setPage({ cursor: view.cursor, state: "loading" });
        try {
            const query = older ? "?before=" + encodeURIComponent(view.cursor) : "";
            const response = await authFetch(`${import.meta.env.VITE_API_URL}/api/messages/${view.peer}${query}`, { signal: controller.signal });
            if (!valid()) return;
            if (response.status === 403) { forbidden.current(view.peer); return; }
            if (!response.ok) throw new Error("History unavailable");
            const data = await response.json();
            if (!valid()) return;
            if (!data.success || !Array.isArray(data.messages)) throw new Error("Invalid history");
            if (older) {
                view.cursor = data.nextCursor || null;
                setMessages(previous => mergeMessages(previous, data.messages));
            } else {
                const overlaps = view.newest && data.messages.some(item => item._id === view.newest);
                // After a long disconnect, restart at the latest continuous window.
                // Preserve socket arrivals newer than this server snapshot.
                const restart = Boolean(view.newest && !overlaps);
                const newest = data.messages.at(-1);
                if (!overlaps || !data.nextCursor) view.cursor = data.nextCursor || null;
                view.newest = newest?._id;
                setMessages(previous => {
                    const keep = restart && newest ? previous.filter(m => m.createdAt > newest.createdAt ||
                        (m.createdAt === newest.createdAt && m._id >= newest._id)) : previous;
                    return mergeMessages(keep, data.messages);
                });
                setHistoryState("ready");
            }
            setPage({ cursor: view.cursor, state: "idle" });
        } catch {
            if (!valid()) return;
            if (older) setPage({ cursor: view.cursor, state: "error" });
            else setHistoryState("error");
        } finally {
            if (view.request === controller) view.request = null;
        }
    }

    useEffect(() => {
        if (!peer) { session.current = null; return; }
        const view = { peer, cursor: null, newest: null, request: null };
        session.current = view;
        setPage({ cursor: null, state: "idle" });
        return () => { view.request?.abort(); session.current = null; };
    }, [peer]);
    useEffect(() => {
        const view = session.current;
        if (!view) return;
        view.request?.abort();
        fetchPage(view, false);
        return () => view.request?.abort();
    }, [peer, retry]);

    function loadOlder() {
        const view = session.current;
        if (view?.peer === peer && activePeer.current === peer && view.cursor && !view.request) fetchPage(view, true);
    }
    return { ...page, loadOlder };
}

import { readJSON } from "../cache/conditional";
import { authFetch } from "../auth/webSession";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { cache, phoneCache, forgetPeer, refresh as invalidate } from "../cache/client";
import socket from "../socket";

const API = import.meta.env.VITE_API_URL;

const empty = [];
async function load({ signal }) {
    const previous = cache.getQueryData(["connections"]);
    const [a, r] = await Promise.all([
        readJSON(API + "/api/connections", signal, previous?.accepted),
        readJSON(API + "/api/connections/requests", signal, previous?.requests)
    ]);
    const connections = a.connections || [];
    const allowed = new Set(connections.map(row => String(row.userId)));
    if (!signal.aborted) {
        // A peer may have removed us while this device was suspended.
        if (previous?.accepted.connections?.some(row => !allowed.has(String(row.userId)))) phoneCache?.clear();
        for (const query of cache.getQueryCache().findAll({ queryKey: ["thread"] })) {
            if (query.queryKey[1] !== "null" && !allowed.has(query.queryKey[1])) forgetPeer(query.queryKey[1]);
        }
    }
    return { accepted: a, requests: r };
}
const refresh = () => invalidate("connections");

export default function useConnections({ onConnectionRemoved } = {}) {
    const { data, error, isPending } = useQuery({ queryKey: ["connections"], queryFn: load });
    const connections = data?.accepted.connections || empty;
    const { incoming = empty, outgoing = empty } = data?.requests || {};
    const previous = useRef(connections);
    const callback = useRef(onConnectionRemoved);
    useEffect(() => { callback.current = onConnectionRemoved; }, [onConnectionRemoved]);
    useEffect(() => {
        const ids = new Set(connections.map(item => String(item.userId)));
        for (const row of previous.current) {
            if (!ids.has(String(row.userId))) callback.current?.(row);
        }
        previous.current = connections;
    }, [connections]);
    useEffect(() => {
        const onRemoved = payload => callback.current?.(payload);
        const onSafety = event => { if (event.detail) onRemoved({ userId: event.detail }); };
        window.addEventListener("chatnova-safety", onSafety);
        socket.on("connectionRemoved", onRemoved);
        return () => {
            window.removeEventListener("chatnova-safety", onSafety);
            socket.off("connectionRemoved", onRemoved);
        };
    }, []);

    const request = async (userId) => {
        const response = await authFetch(`${API}/api/connections/request/${userId}`, { method: "POST" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Request failed");
        await refresh();
        return data;
    };
    const accept = async (connectionId) => {
        const response = await authFetch(`${API}/api/connections/${connectionId}/accept`, { method: "PUT" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Accept failed");
        await refresh();
    };
    const reject = async (connectionId) => {
        const response = await authFetch(`${API}/api/connections/${connectionId}/reject`, { method: "PUT" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Reject failed");
        await refresh();
    };
    const remove = async (connectionId, status = "accepted") => {
        const response = await authFetch(`${API}/api/connections/${connectionId}?status=${status}`, { method: "DELETE" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Remove failed");
        await refresh();
    };

    return { connections, incoming, outgoing, pendingCount: incoming.length, loading: isPending, error: error?.message || "", refresh, request, accept, reject, remove };
}

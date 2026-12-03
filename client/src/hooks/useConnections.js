import { authFetch } from "../auth/webSession";
import { useCallback, useEffect, useRef, useState } from "react";
import socket from "../socket";

const API = import.meta.env.VITE_API_URL;

export default function useConnections({ onRequestReceived, onConnectionRemoved } = {}) {
    const [connections, setConnections] = useState([]);
    const [incoming, setIncoming] = useState([]);
    const [outgoing, setOutgoing] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const version = useRef(0);
    const refresh = useCallback(async () => {
        const current = ++version.current;
        setLoading(true);
        setError("");
        try {
            const [connectionResponse, requestResponse] = await Promise.all([
                authFetch(`${API}/api/connections`),
                authFetch(`${API}/api/connections/requests`)
            ]);
            const connectionData = await connectionResponse.json();
            const requestData = await requestResponse.json();
            if (!connectionResponse.ok || !connectionData.success) throw new Error(connectionData.message || "Could not load connections");
            if (!requestResponse.ok || !requestData.success) throw new Error(requestData.message || "Could not load requests");
            if (current !== version.current) return;
            setConnections(connectionData.connections || []);
            setIncoming(requestData.incoming || []);
            setOutgoing(requestData.outgoing || []);
        } catch (err) {
            if (current === version.current) setError(err.message || "Could not load connections");
        } finally {
            if (current === version.current) setLoading(false);
        }
    }, []);

    useEffect(() => {
        refresh();
        const onRequest = (payload) => { onRequestReceived?.(payload); refresh(); };
        const onAccepted = () => refresh();
        const onRemoved = (payload) => { onConnectionRemoved?.(payload); refresh(); };
        const onSafety = event => {
            if (event.detail) onConnectionRemoved?.({ userId: event.detail });
            refresh();
        };
        window.addEventListener("chatnova-safety", onSafety);
        socket.on("connect", refresh);
        socket.on("safetyChanged", refresh);
        socket.on("directoryChanged", refresh);
        socket.on("connectionRequestReceived", onRequest);
        socket.on("connectionAccepted", onAccepted);
        socket.on("connectionRemoved", onRemoved);
        return () => {
            window.removeEventListener("chatnova-safety", onSafety);
            socket.off("connect", refresh);
            socket.off("safetyChanged", refresh);
            socket.off("directoryChanged", refresh);
            socket.off("connectionRequestReceived", onRequest);
            socket.off("connectionAccepted", onAccepted);
            socket.off("connectionRemoved", onRemoved);
        };
    }, [refresh, onRequestReceived, onConnectionRemoved]);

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
    const remove = async (connectionId) => {
        const response = await authFetch(`${API}/api/connections/${connectionId}`, { method: "DELETE" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Remove failed");
        await refresh();
    };

    return { connections, incoming, outgoing, pendingCount: incoming.length, loading, error, refresh, request, accept, reject, remove };
}

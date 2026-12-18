import { authFetch } from "../auth/webSession";
import { useCallback, useEffect, useRef, useState } from "react";

const API = import.meta.env.VITE_API_URL;

export default function useDiscoverUsers(query, active) {
    const [users, setUsers] = useState([]);
    const nextPage = useRef(1);
    const search = useRef({ query, active });
    const debounce = useRef(null);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const requestRef = useRef(null);

    const load = useCallback(async ({ reset = false } = {}) => {
        if (!search.current.active) return;
        if (reset) clearTimeout(debounce.current);
        requestRef.current?.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        const targetPage = reset ? 1 : nextPage.current;
        setLoading(true);
        setError("");
        try {
            const params = new URLSearchParams({ page: String(targetPage), limit: "20", q: search.current.query.trim().replace(/^@/, "") });
            const response = await authFetch(`${API}/api/users/discover?${params}`, { signal: controller.signal });
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || "Could not discover users");
            if (controller.signal.aborted) return;
            setUsers(current => {
                const rows = reset ? data.users : [...current, ...data.users];
                return [...new Map(rows.map(person => [person.userId, person])).values()];
            });
            nextPage.current = targetPage + 1;
            setHasMore(Boolean(data.pagination?.hasMore));
        } catch (err) {
            if (!controller.signal.aborted) setError(err.message || "Could not discover users");
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        search.current = { query, active };
        let timer;
        if (active) {
            setLoading(true);
            setError("");
            nextPage.current = 1;
            setUsers([]);
            setHasMore(false);
            timer = setTimeout(() => load({ reset: true }), 220);
            debounce.current = timer;
        }
        return () => { clearTimeout(timer); requestRef.current?.abort(); };
    }, [query, active, load]);

    const loadMore = useCallback(() => {
        if (!loading && hasMore) load({ reset: false });
    }, [hasMore, loading, load]);

    const revoke = useCallback(() => {
        // Never leave a blocked result clickable while waiting for the directory to refresh.
        requestRef.current?.abort();
        setUsers([]);
        setHasMore(false);
        if (search.current.active) load({ reset: true });
    }, [load]);
    const refresh = useCallback(() => load({ reset: true }), [load]);
    return { users, loading, hasMore, error, loadMore, refresh, revoke };
}

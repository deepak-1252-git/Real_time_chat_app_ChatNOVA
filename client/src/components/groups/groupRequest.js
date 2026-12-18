import { snapshotFetch } from "../../cache/conditional";

export async function groupRequest(path, method = "GET", body, signal) {
    const response = await snapshotFetch(import.meta.env.VITE_API_URL + "/api/groups" + path, {
        method, signal, cache: "no-store", ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    });
    if (response.status === 204) return;
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data.message || "Could not complete the group request.");
        error.status = response.status;
        throw error;
    }
    return data;
}

export async function loadGroupPage({ pageParam, signal, ids }) {
    const started = performance.now();
    const path = "/inbox" + (ids ? "?ids=" + ids.join(",") : pageParam ? "?before=" + encodeURIComponent(pageParam) : "");
    const data = await groupRequest(path, "GET", null, AbortSignal.any([signal, AbortSignal.timeout(12000)]));
    return { next: data.next, groups: data.groups.map(row => ({
        ...row,
        until: row.last ? started + Date.parse(row.last.expiresAt) - data.serverTime : Infinity,
        badgeUntil: row.unread ? started + row.unreadUntil - data.serverTime : Infinity
    })) };
}

// Only these read models can be persisted. Never serialize the query client,
// a session response, upload ticket, attachment, mutation or pending send.
const allowed = new Set(["me", "profile/me", "connections", "inbox", "groups/inbox",
    "activity/list", "activity/unread", "feed/scroll", "posts/me/scroll"]);
export const day = 86400000;
export const eligible = key => allowed.has(key.join("/"));

function clean(key, value) {
    if (/token|password|secret|credential|authorization|signature|cookie|nonce|^url$|^etag$|^anchor$|^next$|^sync$|^cursor$/i.test(key)) return;
    if (typeof value === "string" && /^https?:/i.test(value) &&
        (/[?#]/.test(value) || /\/s--[^/]+--\//.test(value))) return "";
    return value;
}

export function snapshot(key, data, now = Date.now()) {
    if (!eligible(key) || !data || data.unavailable) return null;
    const area = key[0];
    if (data.pages) {
        const first = data.pages[0];
        if (!first) return null;
        const page = area === "groups" ? { groups: data.pages.flatMap(p => p.groups).slice(0, 80) } :
            { ...first, items: first.items.slice(0, 20), readAt: 0 };
        data = { pages: [page], pageParams: [area === "groups" ? "" : null] };
    }
    const copy = JSON.parse(JSON.stringify(data, clean));
    prune(area, copy, now);
    return copy;
}

// Both wall-clock expiry and server-supplied group deadlines must survive
// a process restart. performance.now() is relative to the current document.
export function prune(area, data, now) {
    let deadline = Infinity;
    if (area === "inbox") {
        for (const [peer, row] of Object.entries(data.lastMessages)) {
            const expires = Date.parse(row.createdAt) + day;
            if (expires > now) deadline = Math.min(deadline, expires);
            else {
                delete data.lastMessages[peer];
                delete data.unreadCounts[peer];
            }
        }
    }
    if (area === "groups") for (const row of data.pages[0].groups) {
        const expires = Math.min(Date.parse(row.last?.createdAt) + day, Date.parse(row.last?.expiresAt));
        if (!(expires > now)) row.last = null;
        if (!row.last || !(row.unreadUntil > now)) row.unread = 0;
        if (row.last) deadline = Math.min(deadline, expires);
        if (row.unread) deadline = Math.min(deadline, row.unreadUntil);
        row.until = row.last ? performance.now() + expires - now : 0;
        row.badgeUntil = row.unread ? performance.now() + row.unreadUntil - now : 0;
    }
    return deadline;
}

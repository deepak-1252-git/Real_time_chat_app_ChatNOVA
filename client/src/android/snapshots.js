import { stickerIds } from "../components/chat/interactions.js";
import { chatLifetime } from "../cache/chatRetention.js";
// Only these read models can be persisted. Never serialize the query client,
// a session response, upload ticket, attachment, mutation or pending send.
const allowed = new Set(["me", "profile/me", "connections", "inbox", "groups/inbox",
    "activity/list", "activity/unread", "feed/scroll", "posts/me/scroll"]);
export const day = 86400000;
const oid = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
export const historyKey = key => key[0] === "thread" ? key.length === 2 && oid(key[1]) :
    key[0] === "group" && key.length === 3 && oid(key[1]) && oid(key[2]);
export const eligible = key => allowed.has(key.join("/")) || historyKey(key);

function historySnapshot(key, data, now) {
    const group = key[0] === "group";
    const source = group ? data.pages?.[0] : data;
    if (!source?.messages || (group && source.membership !== key[2])) return null;
    const messages = [];
    let remaining = 128 * 1024;
    for (const m of source.messages.slice(-30).reverse()) {
        if (m.upload || m.pending || !oid(group ? m.id : m._id)) continue;
        const created = Date.parse(m.createdAt);
        if (!(created <= now + 60000 && created + chatLifetime > now)) continue;
        const text = group ? m.text : m.message;
        if (typeof text !== "string") continue;
        if ((remaining -= text.length) < 0) break;
        // No cursors, signed URLs, files, refresh credentials or pending jobs.
        const common = { ...(oid(m.replyTo) && { replyTo: m.replyTo }),
            ...(stickerIds.includes(m.stickerId) && { stickerId: m.stickerId }),
            createdAt: m.createdAt, clientMessageId: m.clientMessageId,
            photo: !!m.photo, voiceMs: m.voiceMs, reactions: (m.reactions || []).map(r =>
                group ? { emoji: r.emoji, mine: r.mine } : { emoji: r.emoji, userId: r.userId }) };
        messages.push(group ? { ...common, id: m.id, text, author: m.author, mine: m.mine, expiresAt: m.expiresAt } :
            { ...common, _id: m._id, message: text, senderId: m.senderId, receiverId: m.receiverId,
                isRead: m.isRead, isDelivered: m.isDelivered });
    }
    messages.reverse();
    const copy = group ? { pageParams: [""], pages: [{ membership: key[2], messages }] } : { messages };
    return prune(key[0], copy, now) > now ? copy : null;
}

function clean(key, value) {
    if (/token|password|secret|credential|authorization|signature|cookie|nonce|^url$|^etag$|^anchor$|^next$|^sync$|^cursor$/i.test(key)) return;
    if (typeof value === "string" && /^https?:/i.test(value) &&
        (/[?#]/.test(value) || /\/s--[^/]+--\//.test(value))) return "";
    return value;
}

export function snapshot(key, data, now = Date.now()) {
    if (!eligible(key) || !data || data.unavailable) return null;
    if (historyKey(key)) return historySnapshot(key, data, now);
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
    if (area === "thread" || area === "group") {
        const page = area === "group" ? data.pages[0] : data;
        page.messages = page.messages.filter(m => {
            const expires = Math.min(Date.parse(m.createdAt) + chatLifetime,
                area === "group" ? Date.parse(m.expiresAt) : Infinity);
            if (!(expires > now)) return false;
            if (area === "group") m.until = performance.now() + expires - now;
            deadline = Math.min(deadline, expires);
            return true;
        });
        return page.messages.length ? deadline : 0;
    }
    if (area === "inbox") {
        for (const [peer, row] of Object.entries(data.lastMessages)) {
            const expires = Date.parse(row.createdAt) + chatLifetime;
            if (expires > now) deadline = Math.min(deadline, expires);
            else {
                delete data.lastMessages[peer];
                delete data.unreadCounts[peer];
            }
        }
    }
    if (area === "groups") for (const row of data.pages[0].groups) {
        const expires = Math.min(Date.parse(row.last?.createdAt) + chatLifetime, Date.parse(row.last?.expiresAt));
        if (!(expires > now)) row.last = null;
        if (!row.last || !(row.unreadUntil > now)) row.unread = 0;
        if (row.last) deadline = Math.min(deadline, expires);
        if (row.unread) deadline = Math.min(deadline, row.unreadUntil);
        row.until = row.last ? performance.now() + expires - now : 0;
        row.badgeUntil = row.unread ? performance.now() + row.unreadUntil - now : 0;
    }
    return deadline;
}

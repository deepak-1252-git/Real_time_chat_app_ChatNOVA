import { chatLifetime } from "./chatRetention.js";
import { cache, threadKey, discard, phoneCache } from "./client.js";

export const live = (message, now = Date.now()) => Date.parse(message.createdAt) > now - chatLifetime;
const compare = (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || String(a._id).localeCompare(String(b._id));

export function mergeMessages(existing, incoming) {
    const rows = new Map();
    const now = Date.now();
    for (const item of [...existing, ...incoming]) {
        if (live(item, now)) rows.set(item._id, item);
    }
    return [...rows.values()].sort(compare);
}

// Apply a server page, preserving newer socket updates that raced with this request.
export function mergePage(start, current, page, older = false) {
    const before = new Map(start?.messages.map(item => [item._id, item]));
    const changes = current?.messages.filter(item => before.get(item._id) !== item) || [];
    const previous = current?.messages || [];
    // A receipt on an unloaded older page must not insert a single stray row
    // above the current window. It will be read with its normal history page.
    const updates = page.delta && current?.cursor && previous.length
        ? page.messages.filter(item => compare(item, previous[0]) >= 0)
        : page.messages;
    const erased = new Set(current?.erased || []);
    const rows = older ? mergeMessages(updates, previous) :
        mergeMessages(mergeMessages(page.delta ? previous : [], updates), changes);
    return {
        messages: erased.size ? rows.filter(m => !erased.has(m._id)) : rows,
        ...(erased.size && { erased: [...erased] }),
        cursor: page.delta ? current?.cursor : page.nextCursor,
        sync: older ? current?.sync : page.sync
    };
}

function patchThread(peer, change) {
    cache.setQueryData(threadKey(peer), old => old?.messages ? { ...old, messages: change(old.messages) } : undefined);
}
export function markRead(peer) {
    cache.setQueryData(["inbox"], old => old && ({
        ...old, etag: null, unreadCounts: { ...old.unreadCounts, [peer]: 0 }
    }));
}

export function recordMessage(message, received, active) {
    if (!message?._id || !live(message)) return;
    const peer = String(received ? message.senderId : message.receiverId);
    if (message.photo) cache.invalidateQueries({ queryKey: ["shared", peer] });
    const key = threadKey(peer);
    if (cache.getQueryData(key)?.erased?.includes(message._id)) return;
    if (cache.getQueryState(key)?.fetchStatus === "fetching" && !cache.getQueryData(key)) {
        cache.setQueryData(key, { messages: [message], cursor: null });
    } else patchThread(peer, rows => mergeMessages(rows, [message]));
    cache.setQueryData(["inbox"], old => {
        if (!old) return;
        const last = old.lastMessages[peer];
        if (last && compare(last, message) >= 0) return old;
        const unreadCounts = { ...old.unreadCounts };
        if (received && peer !== active) unreadCounts[peer] = (unreadCounts[peer] || 0) + 1;
        return { ...old, etag: null, lastMessages: { ...old.lastMessages, [peer]: message }, unreadCounts };
    });
}

export function receipts(peer, ids, through) {
    const delivered = ids && new Set(ids.map(String));
    patchThread(peer, rows => rows.map(item => {
        if (String(item.receiverId) !== String(peer) || (through && Date.parse(item.createdAt) > Date.parse(through))) return item;
        if (!delivered) return { ...item, isRead: true, isDelivered: true };
        return delivered.has(String(item._id)) ? { ...item, isDelivered: true } : item;
    }));
}
export function reactToMessage({ messageId, reactions }) {
    const matches = { queryKey: ["thread"], predicate: q =>
        q.state.data?.messages?.some(item => item._id === messageId) };
    cache.setQueriesData(matches, page => ({ ...page, messages: page.messages.map(item =>
        item._id === messageId ? { ...item, reactions } : item) }));
}

export function expireChats(now = Date.now()) {
    cache.setQueriesData({ queryKey: ["thread"], predicate: q =>
        q.state.data?.messages?.some(row => !live(row, now)) }, page =>
        ({ ...page, messages: page.messages.filter(row => live(row, now)) }));
    const inbox = cache.getQueryData(["inbox"]);
    if (!inbox) return;
    const expired = Object.keys(inbox.lastMessages).filter(peer => !live(inbox.lastMessages[peer], now));
    if (!expired.length) return;
    const lastMessages = { ...inbox.lastMessages };
    const unreadCounts = { ...inbox.unreadCounts };
    for (const peer of expired) {
        delete lastMessages[peer];
        delete unreadCounts[peer];
    }
    cache.setQueryData(["inbox"], { ...inbox, lastMessages, unreadCounts });
}

export function eraseMessages({ peer, ids }) {
    phoneCache?.forgetHistory("thread", peer);
    const removed = new Set(ids);
    const key = threadKey(peer);
    cache.cancelQueries({ queryKey: key }, { revert: false });
    cache.setQueryData(key, old => old && ({ ...old,
        messages: old.messages.filter(m => !removed.has(m._id)),
        erased: [...new Set([...(old.erased || []), ...ids])].slice(-500)
    }));
    for (const id of ids) cache.removeQueries({ queryKey: ["media", "chat", peer, id] });
    discard({ queryKey: ["shared", peer] });
    cache.invalidateQueries({ queryKey: key });
    cache.invalidateQueries({ queryKey: ["inbox"] });
}

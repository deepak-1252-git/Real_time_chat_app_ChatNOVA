export const reactions = ["👍", "❤️", "😂", "😮", "😢", "🔥"];
export const owns = (message, viewer) => message.mine ?? (String(message.senderId) === String(viewer));
export function summary(message, viewer) {
    const all = message.reactions || [];
    return reactions.flatMap(emoji => {
        const items = all.filter(r => r.emoji === emoji);
        const mine = items.some(r => r.mine ?? String(r.userId || r.user) === String(viewer));
        return items.length ? [{ emoji, count: items.length, mine }] : [];
    });
}
export const copyText = rows => rows.map(m => m.message ?? m.text).join("\n");
export const removable = (rows, viewer) => rows.length > 0 && rows.every(m => owns(m, viewer) && !m.upload);

export function withUploads(rows, uploads, viewer) {
    const sent = new Set(rows.filter(r => owns(r, viewer)).map(row => row.clientMessageId));
    const pending = uploads.filter(item => !sent.has(item.key));
    if (!pending.length) return rows;
    return [...rows, ...pending.map(item => ({
        _id: item.key, id: item.key, createdAt: item.createdAt, mine: true, senderId: viewer, upload: item
    }))].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function pendingJobs(outbox, peer, thread) {
    return outbox.items.filter(item => thread
        ? item.group === thread.id && item.membership === thread.membership
        : !item.group && item.receiverId === String(peer)).map(item => ({
        ...item, kind: "text", key: item.clientMessageId, createdAt: new Date(item.created).toISOString(),
        retry: () => outbox.retry(item.clientMessageId), remove: () => outbox.remove(item.clientMessageId)
    }));
}

// Derive optimistic rows separately so a rollback cannot overwrite a newer
// socket receipt, another member's reaction or a server-side deletion.
export function projectedMessages(rows, viewer, edits, hidden) {
    if (!edits.size && !hidden.size) return rows;
    return rows.filter(m => !hidden.has(m._id || m.id)).map(m => {
        const id = m._id || m.id;
        if (!edits.has(id)) return m;
        const emoji = edits.get(id);
        const rest = (m.reactions || []).filter(r => !(r.mine ?? String(r.userId || r.user) === String(viewer)));
        if (emoji) rest.push({ emoji, mine: true });
        return { ...m, reactions: rest };
    });
}

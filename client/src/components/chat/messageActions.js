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

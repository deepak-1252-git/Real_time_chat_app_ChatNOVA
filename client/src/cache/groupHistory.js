export const groupKey = thread => ["group", thread.id, thread.membership];

// The server sends the complete visible ID window. Never append stale rows
// just because the older local copy had them. A missing base needs a full read.
export function mergeGroupPage(previous, data, started) {
    let messages = data.messages;
    if (data.delta) {
        if (previous?.membership !== data.membership) return null;
        const saved = new Map(previous.messages.map(m => [m.id, m]));
        if (!data.retained.every(m => saved.has(m.id))) return null;
        messages = [...data.retained.map(m => ({ ...saved.get(m.id), ...m })), ...messages];
    }
    return { membership: data.membership, next: data.next, sync: data.sync,
        messages: messages.map(m => ({ ...m, until: started + Date.parse(m.expiresAt) - data.serverTime })) };
}

export function groupRows(data, now) {
    const seen = new Set(), rows = [];
    for (const page of data?.pages ?? []) {
        for (const m of page.messages) {
            if (m.until <= now || seen.has(m.id)) continue;
            seen.add(m.id);
            rows.push(m);
        }
    }
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

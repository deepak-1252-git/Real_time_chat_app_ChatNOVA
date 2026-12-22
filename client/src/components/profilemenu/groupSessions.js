// A browser label is not a hardware ID. Keep every session individually revocable.
export function groupSessions(current, others) {
    const grouped = new Map();
    const ids = new Set();
    for (const session of [current, ...others]) {
        if (ids.has(session.id)) continue;
        ids.add(session.id);
        const name = session.browser ? session.browser + " on " + session.platform : session.platform;
        if (!grouped.has(name)) grouped.set(name, { name, sessions: [] });
        grouped.get(name).sessions.push(session);
    }
    return [...grouped.values()];
}

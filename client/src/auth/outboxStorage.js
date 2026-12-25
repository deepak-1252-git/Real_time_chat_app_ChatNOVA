const storageKey = "chatnova.pendingSends";
export const loginMarker = () => localStorage.getItem("chatnova.sessionChange");

export function clearOutboxStorage() {
    try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be disabled. */ }
}
export function readOutbox(owner, marker) {
    if (!owner || !marker) return [];
    try {
        const data = JSON.parse(sessionStorage.getItem(storageKey));
        if (data?.owner !== owner || data.marker !== marker || !Array.isArray(data.items)) return [];
        return data.items.filter(item => item && typeof item.message === "string" && typeof item.clientMessageId === "string" &&
            typeof item.receiverId === "string" && (!item.group ||
                (/^[a-f0-9]{24}$/.test(item.group) && /^[a-f0-9]{24}$/.test(item.membership) &&
                    item.receiverId === "group:" + item.group)) && item.created > Date.now() - 86400000)
            .map(item => ({ ...item, state: item.state === "blocked" ? "blocked" : "waiting" }));
    } catch { return []; }
}
export function writeOutbox(owner, marker, items) {
    if (!marker || marker !== loginMarker()) return;
    try {
        if (items.length) sessionStorage.setItem(storageKey, JSON.stringify({ owner, marker, items }));
        else clearOutboxStorage();
    } catch { clearOutboxStorage(); }
}

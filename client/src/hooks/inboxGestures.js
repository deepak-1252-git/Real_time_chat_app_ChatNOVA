// Camera opens a permission/compose dialog. Only content destinations can be
// reached with a swipe, so browsing never starts capture or requests access.
const tabs = ["inbox", "feed", "activity", "profile"];
export function swipeTarget(active, start, end) {
    const index = tabs.indexOf(active);
    if (index < 0 || start.x <= 28 || start.x >= start.width - 28) return null;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.abs(dx) < Math.max(58, start.width * .16) || Math.abs(dx) < 1.65 * Math.abs(dy)) return null;
    return tabs[index + (dx < 0 ? 1 : -1)] || null;
}

export function tabDirection(previous, next) {
    if (!tabs.includes(previous) || !tabs.includes(next)) return 0;
    return Math.sign(tabs.indexOf(next) - tabs.indexOf(previous));
}

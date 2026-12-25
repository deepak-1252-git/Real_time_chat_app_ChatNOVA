// Swiping between content never opens a camera or requests a permission.
export const contentTabs = ["inbox", "feed", "activity", "profile"];
export const slots = { inbox: 0, feed: 1, camera: 2, activity: 3, profile: 4 };
export function adjacent(active, dx) {
    const index = contentTabs.indexOf(active);
    return index < 0 || !dx ? null : contentTabs[index + Math.sign(-dx)] || null;
}
export function swipeTarget(active, start, end) {
    if (start.x <= 28 || start.x >= start.width - 28) return null;
    const dx = end.x - start.x, dy = end.y - start.y;
    if (Math.abs(dx) < Math.max(58, start.width * .16) || Math.abs(dx) < 1.65 * Math.abs(dy)) return null;
    return adjacent(active, dx);
}

export function tabDirection(previous, next) {
    if (!contentTabs.includes(previous) || !contentTabs.includes(next)) return 0;
    return Math.sign(contentTabs.indexOf(next) - contentTabs.indexOf(previous));
}

// Critically damped spring. Normalise the endpoint so no gap shows at either edge.
export function spring(t) {
    const x = 8 * Math.max(0, Math.min(1, t));
    return (1 - (1 + x) * Math.exp(-x)) / (1 - 9 * Math.exp(-8));
}

export function positions(from, to, progress) {
    const direction = tabDirection(from, to);
    const value = Math.min(1, Math.max(0, progress));
    return {
        first: -100 * direction * value, next: 100 * direction * (1 - value),
        indicator: slots[from] + (slots[to] - slots[from]) * value
    };
}

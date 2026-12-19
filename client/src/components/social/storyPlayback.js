export const storyDuration = 8000;
export const holdThreshold = 250;

// Keep the list in the order it was when the viewer opened. Only IDs cross
// into the viewer, never a cached photo or a previously granted permission.
export function storyQueue(rows, start) {
    const ids = [...new Set(rows.map(row => row._id))];
    return ids.includes(start) ? { ids, start } : { ids: [start], start };
}

export function tapAction(start, end, width) {
    if (end.time - start.time >= holdThreshold || Math.hypot(end.x - start.x, end.y - start.y) > 12) return null;
    if (end.x < width * 0.35) return "previous";
    if (end.x > width * 0.65) return "next";
    return "toggle";
}

export function storyAge(createdAt, now = Date.now()) {
    const minutes = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60000));
    if (!minutes) return "Just now";
    return minutes < 60 ? minutes + "m ago" : Math.floor(minutes / 60) + "h ago";
}

// Active intervals only. Each slide owns a clock, so loading, holding, safety
// actions and background time never consume the next slide's eight seconds.
export function storyClock() {
    let elapsed = 0, started = null;
    function read(now) {
        return Math.min(storyDuration, elapsed + (started === null ? 0 : Math.max(0, now - started)));
    }
    return {
        start(now) { started ??= now; },
        pause(now) { elapsed = read(now); started = null; },
        read
    };
}

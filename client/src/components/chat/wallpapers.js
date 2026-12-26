export const designs = Object.freeze({
    light: "Doodle light",
    purple: "Doodle purple",
    spooky: "Spooky",
    constellation: "Constellation",
    scribble: "Scribble",
    plain: "Plain",
    "ocean-sunset": "Ocean Sunset",
    "doodle-days": "Doodle Days",
    "moon-club": "Moon Club",
    "road-trip": "Road Trip",
    "star-dust": "Star Dust",

});
export const defaultDesign = "light";

const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
// Keep raw account, contact and membership IDs out of stored preference keys.
// This is data minimisation only. Wallpaper choices are not secrets.
export async function wallpaperKey(owner, kind, peer, seat) {
    if (!validId(owner)) return null;
    let scope;
    if (kind === "default") scope = [owner, kind];
    else if (kind === "dm" && validId(peer)) scope = [owner, kind, peer];
    else if (kind === "group" && validId(peer) && validId(seat)) scope = [owner, kind, peer, seat];
    else return null;
    try {
        const input = new TextEncoder().encode(scope.join("."));
        const digest = await crypto.subtle.digest("SHA-256", input);
        return "chatnova.wallpaper.v1." + Array.from(new Uint8Array(digest),
            byte => byte.toString(16).padStart(2, "0")).join("");
    } catch { return null; }
}

export function readDesign(key, storage) {
    if (!key) return null;
    try {
        const value = (storage || window.localStorage).getItem(key);
        return Object.hasOwn(designs, value) ? value : null;
    } catch { return null; }
}

export function saveDesign(key, value, storage) {
    if (!key || (value !== null && (typeof value !== "string" || !Object.hasOwn(designs, value)))) return false;
    try {
        const target = storage || window.localStorage;
        if (value === null) target.removeItem(key);
        else target.setItem(key, value);
        return true;
    } catch { return false; }
}

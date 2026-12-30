import { chatLifetime } from "../cache/chatRetention.js";
import { cache, attachPhoneCache } from "../cache/client";
import { clearPreviews, purgePending, requirePurge } from "./previewCleanup";
import { nativeSession } from "./bridge";
import { day, eligible, historyKey, prune, snapshot } from "./snapshots";

// Android WebView's private origin, excluded from Android backups. Reads are
// gated by the owner returned from the native vault, never by localStorage.
// Keep the identity and inbox needed to restore a chat with the same
// upper bound as its history. Feed, activity and post previews keep their own limit.
function previewLimit(key) {
    return historyKey(key) || ["me", "connections", "inbox", "groups"].includes(key[0]) ? chatLifetime : day;
}
const dbName = "chatnova-preview-v1";
function openDatabase() {
    return new Promise((resolve, reject) => {
        let blocked = false;
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore("views");
            request.result.createObjectStore("photos").createIndex("age", "saved");
        };
        request.onsuccess = () => blocked ? request.result.close() : resolve(request.result);
        request.onerror = request.onblocked = () => {
            blocked = true;
            reject(new Error("Preview storage unavailable"));
        };
    });
}

function read(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function restorePhone() {
    let db;
    try {
        const result = await Promise.all([openDatabase(), nativeSession.cacheOwner().catch(() => null)]);
        db = result[0];
        await connect(db, result[1]?.id || null);
    } catch {
        db?.close();
        // If the storage layer never attaches, a subsequent logout cannot
        // clear it directly. Require a clean start on the next successful open.
        requirePurge();
    }
}

async function connect(db, initialOwner) {
    let owner = initialOwner;
    let disabled = false;
    let unsubscribe;
    let revision = 0;
    const timers = new Map();
    const histories = new Map();
    const store = (table, mode = "readonly") => db.transaction(table, mode).objectStore(table);
    const views = () => store("views", "readwrite");
    const photos = () => store("photos", "readwrite");
    function reset() {
        revision++;
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        histories.clear();
    }
    function disable() {
        if (disabled) return;
        disabled = true;
        reset();
        owner = null;
        unsubscribe?.();
        attachPhoneCache(undefined);
        requirePurge();
        db.close();
    }
    function failedClear() {
        disable();
        // Best effort if the connection is already closed. Even if deletion
        // is blocked, the durable marker prevents a stale restore.
        try { indexedDB.deleteDatabase(dbName); } catch { /* Retry on the next launch. */ }
    }
    function clear(signOut = false) {
        reset();
        if (signOut) owner = null;
        clearPreviews(db, failedClear);
    }
    function guard(fn) {
        return (...args) => {
            if (disabled) return;
            try { return fn(...args); }
            catch { disable(); }
        };
    }
    db.onversionchange = disable;
    db.onclose = disable;

    function forget(name) {
        clearTimeout(timers.get(name));
        timers.delete(name);
        histories.delete(name);
        views().delete(name);
    }
    function forgetHistory(area, id) {
        for (const name of histories.keys()) {
            const [kind, peer] = name.split("/");
            if (kind === area && (!id || peer === String(id))) forget(name);
        }
    }
    function persist(row) {
        const name = row.key.join("/");
        clearTimeout(timers.get(name));
        if (row.owner !== owner) return;
        const now = Date.now();
        const deadline = Math.min(row.saved + previewLimit(row.key), prune(row.key[0], row.data, now));
        if (deadline <= now) { forget(name); return false; }
        if (historyKey(row.key)) {
            histories.set(name, row.saved);
            if (histories.size > 16) {
                const oldest = [...histories].sort((a, b) => a[1] - b[1])[0][0];
                forget(oldest);
                if (oldest === name) return false;
            }
        }
        views().put(row, name);
        timers.set(name, setTimeout(guard(() => persist(row)), deadline - now + 1));
        return true;
    }

    // Each write owns one view. GC of an unmounted screen must not wipe
    // the saved first page or extend the lifetime of an unrelated preview.
    const rows = !owner || purgePending() ? [] : await read(store("views").getAll());
    if (disabled) return;
    const now = Date.now();
    const ready = [];
    if (!owner || rows.some(row => !row || row.owner !== owner || !Array.isArray(row.key) ||
        !eligible(row.key) || !Number.isFinite(row.saved) || row.saved > now + 60000) ||
        !rows.some(row => row.key[0] === "me" && row.data?.id === owner && row.saved > now - chatLifetime)) {
        clear();
    } else {
        // Validate everything before exposing even one preview. Reapply the
        // same allowlist and time limits to rows saved by older app versions.
        try {
            for (const row of rows) {
                if (row.saved <= now - previewLimit(row.key)) continue;
                const data = snapshot(row.key, row.data, now);
                if (data) ready.push({ ...row, data });
            }
        } catch {
            ready.length = 0;
            clear();
            if (disabled) return;
        }
        const kept = new Set(ready.map(row => row.key.join("/")));
        for (const row of rows) {
            const name = row.key.join("/");
            if (!kept.has(name)) views().delete(name);
        }
    }
    if (disabled) return;

    // A post ID identifies immutable media even when the provider signs a
    // fresh URL. Store only a small preview. Full bytes still require auth.
    function trim() {
        const cursor = photos().index("age").openCursor(null, "prev");
        let kept = 0;
        cursor.onsuccess = () => {
            const item = cursor.result;
            if (!item) return;
            if (++kept > 40 || item.key <= Date.now() - day) item.delete();
            item.continue();
        };
    }
    trim();
    async function photo(id, blob) {
        if (!owner || !/^[a-f0-9]{24}$/.test(id)) return null;
        const current = revision;
        const old = await read(store("photos").get(id));
        if (current !== revision) return null;
        if (old?.owner === owner && old.saved > Date.now() - day) return old.image;
        if (!blob || !blob.type.startsWith("image/")) return null;
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        try {
            const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        } finally { bitmap.close(); }
        const image = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.74));
        if (current === revision && image && image.size <= 65536) {
            photos().put({ owner, saved: Date.now(), image }, id);
            trim();
        }
    }

    function forgetPost(id) {
        revision++;
        photos().delete(id);
        for (const key of ["feed/scroll", "posts/me/scroll", "activity/list"]) {
            clearTimeout(timers.get(key));
            timers.delete(key);
            views().delete(key);
        }
    }

    const restored = ready.filter(persist);
    for (const row of restored) {
        cache.setQueryData(row.key, structuredClone(row.data), { updatedAt: 1 });
        cache.invalidateQueries({ queryKey: row.key, exact: true, refetchType: "none" });
    }
    attachPhoneCache({ clear, photo, forgetHistory: guard(forgetHistory),
        forgetPost: guard(forgetPost), get owner() { return owner; } });
    unsubscribe = cache.getQueryCache().subscribe(guard(({ query, type, action }) => {
        const key = query.queryKey;
        if (type !== "updated") return;
        if (action?.type === "error" && historyKey(key) && [401, 403, 404, 410].includes(action.error?.status)) {
            forgetHistory(key[0], key[1]);
        }
        if (action?.type !== "success") return;
        const data = query.state.data;
        if (key[0] === "groups" && key[1] === "detail" && data?.unavailable) forgetHistory("group", key[2]);
        if (!eligible(key)) return;
        if (key[0] === "me" && data?.id !== owner) {
            clear();
            if (disabled) return;
            owner = data?.id;
        }
        if (!owner || cache.getQueryData(["me"])?.id !== owner) return;
        const copy = snapshot(key, data);
        if (copy) persist({ owner, saved: Date.now(), key, data: copy });
        else forget(key.join("/"));
    }));
}

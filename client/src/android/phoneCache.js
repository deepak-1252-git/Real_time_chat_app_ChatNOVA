import { cache, attachPhoneCache } from "../cache/client";
import { nativeSession } from "./bridge";
import { day, eligible, historyKey, prune, snapshot } from "./snapshots";

// Android WebView's private origin, excluded from Android backups. Reads are
// gated by the owner returned from the native vault, never by localStorage.
function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("chatnova-preview-v1", 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore("views");
            request.result.createObjectStore("photos").createIndex("age", "saved");
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = request.onblocked = () => reject(new Error("Preview storage unavailable"));
    });
}

function read(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function restorePhone() {
    const [db, session] = await Promise.all([openDatabase(), nativeSession.cacheOwner()]);
    let owner = session.id || null;
    let revision = 0;
    const timers = new Map();
    const histories = new Map();
    const store = (table, mode = "readonly") => db.transaction(table, mode).objectStore(table);
    const views = () => store("views", "readwrite");
    const photos = () => store("photos", "readwrite");
    function clear(signOut = false) {
        revision++;
        if (signOut) owner = null;
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        histories.clear();
        const tx = db.transaction(["views", "photos"], "readwrite");
        tx.objectStore("views").clear();
        tx.objectStore("photos").clear();
    }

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
        const deadline = Math.min(row.saved + day, prune(row.key[0], row.data, now));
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
        timers.set(name, setTimeout(() => persist(row), deadline - now + 1));
        return true;
    }

    // Each write owns one view. GC of an unmounted screen must not wipe
    // the saved first page or extend the lifetime of an unrelated preview.
    const rows = await read(store("views").getAll());
    if (!owner || !rows.some(row => row.key[0] === "me" && row.data.id === owner && row.saved > Date.now() - day)
        || rows.some(row => row.owner !== owner)) {
        clear();
    } else {
        for (const row of rows) {
            if (!eligible(row.key) || row.saved <= Date.now() - day) {
                views().delete(row.key.join("/"));
                continue;
            }
            if (!persist(row)) continue;
            cache.setQueryData(row.key, structuredClone(row.data), { updatedAt: 1 });
            cache.invalidateQueries({ queryKey: row.key, exact: true, refetchType: "none" });
        }
    }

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

    attachPhoneCache({ clear, photo, forgetHistory, forgetPost, get owner() { return owner; } });
    cache.getQueryCache().subscribe(({ query, type, action }) => {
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
            owner = data?.id;
        }
        if (!owner || cache.getQueryData(["me"])?.id !== owner) return;
        const copy = snapshot(key, data);
        if (copy) persist({ owner, saved: Date.now(), key, data: copy });
        else forget(key.join("/"));
    });
    db.onversionchange = () => db.close();
}

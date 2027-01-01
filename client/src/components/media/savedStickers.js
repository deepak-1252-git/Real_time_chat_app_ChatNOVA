import { cache } from "../../cache/client";

// Store only the normalized PNG that was actually sent. No chat, recipient,
// clipboard history or expiring attachment URL is kept here.
export const savedKey = owner => ["saved-stickers", String(owner)];

function openShelf() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("chatnova-stickers", 1);
        request.onupgradeneeded = () => {
            const store = request.result.createObjectStore("stickers", { keyPath: ["owner", "id"] });
            store.createIndex("recent", ["owner", "updated"]);
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function access(owner, mode, run) {
    if (!owner) throw Error("Sign in to use saved stickers.");
    const db = await openShelf();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction("stickers", mode);
            const store = tx.objectStore("stickers");
            const range = IDBKeyRange.bound([String(owner), 0], [String(owner), Number.MAX_SAFE_INTEGER]);
            tx.onabort = () => reject(tx.error || Error("Sticker storage unavailable."));
            const request = run(store, range);
            tx.oncomplete = () => resolve(request.result);
        });
    } finally {
        db.close();
    }
}

export async function loadStickers(owner) {
    const rows = await access(owner, "readonly", (store, range) => store.index("recent").getAll(range));
    return rows.reverse();
}

export async function rememberSticker(owner, blob) {
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const id = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    await access(owner, "readwrite", store =>
        store.put({ owner: String(owner), id, updated: Date.now(), blob }));
    await cache.invalidateQueries({ queryKey: savedKey(owner) });
}

export async function removeSticker(owner, id) {
    await access(owner, "readwrite", store => store.delete([String(owner), id]));
    await cache.invalidateQueries({ queryKey: savedKey(owner) });
}


// Only the prepared image and publish metadata are saved. Never store a session
// token, a Cloudinary signature, or the original photo with its EXIF metadata.
function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("chatnova-publish", 1);
        request.onupgradeneeded = () => {
            const store = request.result.createObjectStore("drafts", { keyPath: "id" });
            store.createIndex("owner", "owner");
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function run(mode, operation) {
    const db = await openDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction("drafts", mode);
            const request = operation(transaction.objectStore("drafts"));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally { db.close(); }
}

export function saveDraft({ id, owner, kind, fields, draft, created }) {
    const { key, assetId, photo, submitted } = draft;
    return run("readwrite", store => store.put({
        id, owner, kind, fields, created, draft: { key, assetId, photo, submitted }
    }));
}
export const removeDraft = id => run("readwrite", store => store.delete(id));
export const readDrafts = owner => run("readonly", store => store.index("owner").getAll(owner));

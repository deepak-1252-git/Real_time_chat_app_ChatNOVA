// A reload can interrupt IndexedDB before both stores commit. Keep a tiny
// pending marker, with no user data, until the same clear has committed.
const key = "chatnova.android.purgePreviews";
let sequence = 0;
export function purgePending() {
    try { return localStorage.getItem(key) !== null; }
    catch { return true; }
}

export function requirePurge() {
    const marker = Date.now() + "-" + ++sequence;
    try { localStorage.setItem(key, marker); } catch { /* Still attempt the transaction. */ }
    return () => {
        try {
            if (localStorage.getItem(key) === marker) localStorage.removeItem(key);
        } catch { /* The next launch will clear the stores again. */ }
    };
}

export function clearPreviews(db, failed) {
    const finish = requirePurge();
    try {
        const tx = db.transaction(["views", "photos"], "readwrite");
        tx.onabort = failed;
        tx.objectStore("views").clear();
        tx.objectStore("photos").clear();
        tx.oncomplete = finish;
    } catch {
        failed();
    }
}

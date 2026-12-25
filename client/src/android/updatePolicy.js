const prefix = "chatnova.android.";
const cacheKey = prefix + "release";
const laterKey = prefix + "later";
const hour = 3600000;

export function validRelease(r) {
    return !!r && Number.isInteger(r.latestVersionCode) && r.latestVersionCode <= 2100000000 &&
        Number.isInteger(r.minVersionCode) && r.minVersionCode > 0 && r.minVersionCode <= r.latestVersionCode &&
        typeof r.versionName === "string" && /^\d{1,6}\.\d{1,6}(?:\.\d{1,6})?$/.test(r.versionName) &&
        r.apkUrl === "https://github.com/deepak-1252-git/Real_time_chat_app_ChatNOVA/releases/download/v" +
            r.versionName + "/app-release.apk" &&
        typeof r.sha256 === "string" && /^[a-f0-9]{64}$/i.test(r.sha256) &&
        Number.isInteger(r.sizeBytes) && r.sizeBytes > 0 && r.sizeBytes <= 256 * 1024 * 1024 &&
        Array.isArray(r.notes) && r.notes.length <= 8 &&
        r.notes.every(line => typeof line === "string" && line.trim() && line.length <= 200);
}

function read(store, key) {
    try { return JSON.parse(store.getItem(key)); } catch { return null; }
}
function write(store, key, value) {
    try { store.setItem(key, JSON.stringify(value)); } catch { /* Storage unavailable */ }
}

export function later(release, store, now = Date.now()) {
    write(store, laterKey, { code: release.latestVersionCode, until: now + 24 * hour });
}

export function offer(release, installed, store, now = Date.now()) {
    if (!validRelease(release) || installed >= release.latestVersionCode) return null;
    const required = installed < release.minVersionCode;
    const delay = read(store, laterKey);
    if (!required && delay?.code === release.latestVersionCode && now < delay.until &&
        delay.until - now <= 24 * hour) return null;
    return { ...release, required };
}

export function showChanges(code, upgraded, store) {
    const previous = read(store, prefix + "installed");
    return previous == null ? upgraded : previous < code;
}
export function rememberInstall(code, store) {
    write(store, prefix + "installed", code);
}

// Keep a known minimum version across restarts and temporary network errors.
export function releaseReader(store, request, timeoutMs = 8000) {
    let pending, latest;
    async function readRelease(now) {
        const saved = latest ?? read(store, cacheKey);
        const prior = validRelease(saved?.release) ? saved.release : null;
        // Older clients wrote "checked" before fetching. Only a confirmed
        // announcement or an explicit HTTP 204 earns the full six-hour TTL.
        const ttl = saved?.confirmed && (prior || saved.release === null) ? 6 * hour : 5 * 60000;
        if (Number.isFinite(saved?.checked) && now >= saved.checked && now - saved.checked < ttl) return prior;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        latest = { checked: now, release: prior, confirmed: false };
        try {
            const response = await request(controller.signal);
            if (!response.ok) return prior;
            const release = response.status === 204 ? null : await response.json();
            if (response.status !== 204 && !validRelease(release)) return prior;
            latest = { checked: now, release, confirmed: true };
            return release;
        } catch {
            return prior;
        } finally {
            clearTimeout(timeout);
            write(store, cacheKey, latest);
        }
    }
    return (now = Date.now()) => {
        if (!pending) pending = readRelease(now).finally(() => { pending = null; });
        return pending;
    };
}

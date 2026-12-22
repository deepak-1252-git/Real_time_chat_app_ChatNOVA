// Only announce a published asset. Never reflect unrelated deployment settings.
function readVersion(raw) {
    if (!raw?.trim()) return null;
    const { latestVersionCode, minVersionCode, versionName, notes, apkUrl, sha256, sizeBytes } = JSON.parse(raw);
    const expected = "https://github.com/deepak-1252-git/Real_time_chat_app_ChatNOVA/releases/download/v" +
        versionName + "/app-release.apk";
    if (!Number.isInteger(latestVersionCode) || latestVersionCode > 2100000000 ||
        !Number.isInteger(minVersionCode) || minVersionCode < 1 || minVersionCode > latestVersionCode ||
        typeof versionName !== "string" || !/^\d{1,6}\.\d{1,6}(?:\.\d{1,6})?$/.test(versionName) ||
        apkUrl !== expected || typeof sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(sha256) ||
        !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 256 * 1024 * 1024 ||
        !Array.isArray(notes) || notes.length > 8 ||
        !notes.every(line => typeof line === "string" && line.trim() && line.length <= 200)) {
        throw new Error("Invalid Android release metadata");
    }
    return { latestVersionCode, minVersionCode, versionName, notes, apkUrl, sha256: sha256.toLowerCase(), sizeBytes };
}

function appVersion(_req, res) {
    res.set("Cache-Control", "no-store");
    try {
        const release = readVersion(process.env.CHATNOVA_ANDROID_RELEASE);
        return release ? res.json(release) : res.status(204).end();
    } catch {
        return res.status(503).json({ message: "Update information is unavailable." });
    }
}

module.exports = { appVersion, readVersion };

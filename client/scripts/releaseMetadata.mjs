import { createHash } from "node:crypto";
import release from "../android/release.json" with { type: "json" };

export function releaseMetadata(bytes, code, name) {
    const { versionCode, versionName, minVersionCode, notes } = release;
    if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000 ||
        typeof versionName !== "string" || versionCode !== Number(code) || versionName !== name ||
        !Number.isInteger(minVersionCode) || minVersionCode < 1 || minVersionCode > versionCode ||
        !/^\d{1,6}\.\d{1,6}(?:\.\d{1,6})?$/.test(versionName) ||
        !Array.isArray(notes) || notes.length > 8 ||
        !notes.every(line => typeof line === "string" && line.trim() && line.length <= 200) ||
        !bytes.length || bytes.length > 256 * 1024 * 1024) {
        throw new Error("Check android/release.json and the actual signed APK version and size.");
    }
    return {
        latestVersionCode: versionCode, minVersionCode, versionName, notes,
        apkUrl: "https://github.com/deepak-1252-git/Real_time_chat_app_ChatNOVA/releases/download/v" +
            versionName + "/app-release.apk",
        sha256: createHash("sha256").update(bytes).digest("hex"),
        sizeBytes: bytes.length
    };
}

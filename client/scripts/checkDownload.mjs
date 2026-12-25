import { verifyDownload } from "./verifyRelease.mjs";

try {
    if (process.argv.length !== 3 || !process.argv[2].trim()) {
        throw new Error("Pass one path to the APK downloaded from GitHub Releases.");
    }
    const result = verifyDownload(process.argv[2]);
    console.log("Verified signed APK against both build reports.");
    console.log(result.versionName, result.latestVersionCode, result.sizeBytes, "bytes");
    console.log("SHA-256", result.sha256);
    console.log("Expected URL", result.apkUrl);
} catch (error) {
    console.error("Verification failed.", error.message);
    process.exitCode = 1;
}

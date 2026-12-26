import { releaseMetadata } from "./releaseMetadata.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

// Public SHA-256 fingerprint of the installed v2.0 (11) release certificate.
// A different valid keystore would still produce an incompatible update.
export const installedSigner = "5d807950014452748ebdfe78fe79504a15bc4ab8d165a731a08b2d64fd54ee6c";

export const executable = name => process.platform === "win32" ? name + ".exe" : name;
export const jdk = name => process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", executable(name)) : executable(name);
const digest = data => createHash("sha256").update(data).digest("hex");

export function buildTools() {
    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    if (!sdk) throw new Error("Set ANDROID_HOME to verify the release with Android Build Tools.");
    const root = join(sdk, "build-tools");
    const tools = readdirSync(root).filter(name => /^\d+\.\d+\.\d+$/.test(name))
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
        .map(name => join(root, name))
        .find(dir => existsSync(join(dir, "lib", "apksigner.jar")) &&
            existsSync(join(dir, executable("aapt"))) && existsSync(join(dir, executable("zipalign"))));
    if (!tools) throw new Error("Install Android SDK Build Tools to verify the APK.");
    return tools;
}

const releaseApk = resolve("android/app/build/outputs/apk/release/app-release.apk");

// Run only for a new release build. A failed build must not leave an old
// checksum and announcement next to a new, unverified APK.
export function clearGeneratedReports(apk = releaseApk) {
    for (const suffix of [".json", ".sha256"]) rmSync(apk + suffix, { force: true });
}

export function inspectApk(apk) {
    const file = statSync(apk);
    if (!file.isFile() || file.size < 1 || file.size > 256 * 1024 * 1024) {
        throw new Error("Expected a nonempty APK up to 256 MiB.");
    }
    const tools = buildTools();
    const report = execFileSync(jdk("java"), ["-jar", join(tools, "lib", "apksigner.jar"),
        "verify", "--print-certs", apk], { encoding: "utf8" });
    const certs = [...report.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([\da-f]{64})/gmi)];
    if (certs.length !== 1 || certs[0][1].toLowerCase() !== installedSigner || /CN=Android Debug\b/i.test(report)) {
        throw new Error("The APK must use the original ChatNOVA release certificate.");
    }
    return inspectManifest(apk, tools);
}

export function inspectManifest(apk, tools = buildTools()) {
    const manifest = execFileSync(join(tools, executable("aapt")), ["dump", "badging", apk], { encoding: "utf8" });
    const version = manifest.match(/^package: name='com\.chatnova\.app' versionCode='(\d+)' versionName='([^']+)'/m);
    if (!version || /^application-debuggable/m.test(manifest)) throw new Error("Unexpected package or debuggable release.");
    return releaseMetadata(readFileSync(apk), version[1], version[2]);
}

export function requireOriginalKey(store, alias, password) {
    let certificate;
    try {
        certificate = execFileSync(jdk("keytool"), ["-exportcert", "-keystore", store,
            "-alias", alias, "-storepass:env", "CHATNOVA_STORE_PASSWORD"], {
            env: { ...process.env, CHATNOVA_STORE_PASSWORD: password },
            stdio: ["ignore", "pipe", "pipe"]
        });
    } catch {
        throw new Error("Could not open the certificate. Check the keystore path, alias and store password.");
    }
    if (digest(certificate) !== installedSigner) {
        throw new Error("Wrong signing certificate. Select the original ChatNOVA v2.0 keystore and alias.");
    }
}

export function writeReports(apk, metadata) {
    writeFileSync(apk + ".sha256", metadata.sha256 + "  app-release.apk\n");
    writeFileSync(apk + ".json", JSON.stringify(metadata) + "\n");
}

export function verifyRelease() {
    const metadata = inspectApk(releaseApk);
    requireOriginalKey(process.env.CHATNOVA_STORE_FILE, process.env.CHATNOVA_KEY_ALIAS, process.env.CHATNOVA_STORE_PASSWORD);
    writeReports(releaseApk, metadata);
    console.log("Verified ChatNOVA", metadata.versionName, "version code", metadata.latestVersionCode);
    console.log("Certificate SHA-256", installedSigner);
    console.log("APK SHA-256", metadata.sha256);
}

export function compareReports(metadata, json, checksum) {
    if (!isDeepStrictEqual(JSON.parse(json), metadata) ||
        checksum.trim() !== metadata.sha256 + "  app-release.apk") {
        throw new Error("APK and generated reports differ. Do not announce this update.");
    }
}

// Verification is read-only and needs no signing credentials.
export function verifyDownload(download, reference = releaseApk) {
    const apk = resolve(download);
    const metadata = inspectApk(apk);
    compareReports(metadata, readFileSync(reference + ".json", "utf8"),
        readFileSync(reference + ".sha256", "utf8"));
    return metadata;
}

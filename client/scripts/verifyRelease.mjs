import { releaseMetadata } from "./releaseMetadata.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Public SHA-256 fingerprint of the installed v2.0 (11) release certificate.
// A different valid keystore would still produce an incompatible update.
const installedSigner = "5d807950014452748ebdfe78fe79504a15bc4ab8d165a731a08b2d64fd54ee6c";

const executable = name => process.platform === "win32" ? name + ".exe" : name;
const jdk = name => process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", executable(name)) : executable(name);
const digest = data => createHash("sha256").update(data).digest("hex");

function buildTools() {
    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    if (!sdk) throw new Error("Set ANDROID_HOME to verify the release with Android Build Tools.");
    const root = join(sdk, "build-tools");
    const tools = readdirSync(root).filter(name => /^\d+\.\d+\.\d+$/.test(name))
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
        .map(name => join(root, name))
        .find(dir => existsSync(join(dir, "lib", "apksigner.jar")) && existsSync(join(dir, executable("aapt"))));
    if (!tools) throw new Error("Install Android SDK Build Tools to verify the APK.");
    return tools;
}

export function verifyRelease() {
    const apk = resolve("android/app/build/outputs/apk/release/app-release.apk");
    const tools = buildTools();
    const report = execFileSync(jdk("java"), ["-jar", join(tools, "lib", "apksigner.jar"),
        "verify", "--print-certs", apk], { encoding: "utf8" });
    const certs = [...report.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([\da-f]{64})/gmi)];
    // Export only the public certificate. Keytool reads the password from the
    // environment so it never appears in the command line or verification log.
    const certificate = execFileSync(jdk("keytool"), ["-exportcert", "-keystore", process.env.CHATNOVA_STORE_FILE,
        "-alias", process.env.CHATNOVA_KEY_ALIAS, "-storepass:env", "CHATNOVA_STORE_PASSWORD"]);
    if (certs.length !== 1 || certs[0][1].toLowerCase() !== digest(certificate) || /CN=Android Debug\b/i.test(report)) {
        throw new Error("The signed APK must use the configured release certificate.");
    }
    if (digest(certificate) !== installedSigner) {
        throw new Error("Use the same signing key as ChatNOVA v2.0 (11). Release metadata was not generated.");
    }
    const manifest = execFileSync(join(tools, executable("aapt")), ["dump", "badging", apk], { encoding: "utf8" });
    const version = manifest.match(/^package: name='com\.chatnova\.app' versionCode='(\d+)' versionName='([^']+)'/m);
    if (!version || /^application-debuggable/m.test(manifest)) throw new Error("Unexpected package or debuggable release.");
    const metadata = releaseMetadata(readFileSync(apk), version[1], version[2]);
    const hash = metadata.sha256;
    writeFileSync(apk + ".json", JSON.stringify(metadata) + "\n");
    writeFileSync(apk + ".sha256", hash + "  app-release.apk\n");
    console.log("Verified ChatNOVA", version[2], "version code", version[1]);
    console.log("Certificate SHA-256", digest(certificate));
    console.log("APK SHA-256", hash);
}

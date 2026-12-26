import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { buildTools, executable, inspectApk, inspectManifest, installedSigner, jdk,
    requireOriginalKey, verifyDownload, writeReports } from "./verifyRelease.mjs";
import release from "../android/release.json" with { type: "json" };

export const sourceName = "app-release-unsigned.apk";
const outputName = "app-release.apk";
const readJson = file => JSON.parse(readFileSync(file, "utf8"));
const official = new Set(["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]);

// Vite copies public/ verbatim to both platforms. Stop before a private
// config, signing file or symbolic link can enter the release artifacts.
export function checkPublicFiles(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, item.name);
        if (item.isSymbolicLink() || /^(?:\.env(?:\.|$)|\.git$|google-services\.json$|.*(?:firebase-admin|service[-_]?account).*\.json$)|\.(?:jks|keystore|pfx|p12|key|pem|apk|aab)$/i.test(item.name)) {
            throw new Error("Remove private configuration, packages and links from public/ before building.");
        }
        if (item.isDirectory()) checkPublicFiles(path);
    }
}

export function detectTools(env = process.env) {
    const local = env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Android", "Sdk");
    const studio = env.ProgramFiles && join(env.ProgramFiles, "Android", "Android Studio", "jbr");
    if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && local && existsSync(local)) env.ANDROID_HOME = local;
    if (!env.JAVA_HOME && studio && existsSync(join(studio, "bin", "keytool.exe"))) env.JAVA_HOME = studio;
}

function align(apk, tools) {
    execFileSync(join(tools, executable("zipalign")), ["-c", "-P", "16", "4", apk], { stdio: "pipe" });
}

export function describeInput(apk) {
    const tools = buildTools();
    const { sizeBytes, sha256, latestVersionCode, versionName } = inspectManifest(apk, tools);
    align(apk, tools);
    return { file: sourceName, sizeBytes, sha256, latestVersionCode, versionName, signer: installedSigner };
}

export function matchInput(expected, actual) {
    if (!isDeepStrictEqual(expected, actual)) throw new Error("Unsigned input differs from this kit. Extract a fresh copy.");
}

export function preflight(root) {
    detectTools();
    const apk = join(root, sourceName);
    if (!existsSync(apk) || !statSync(apk).isFile()) throw new Error("Extract the entire release kit first.");
    for (const tool of ["java", "keytool"]) {
        try { execFileSync(jdk(tool), [tool === "java" ? "-version" : "-help"], { stdio: "pipe" }); }
        catch { throw new Error("Set JAVA_HOME to a JDK with java and keytool. Use JDK 21."); }
    }
    const actual = describeInput(apk);
    matchInput(readJson(join(root, "input.json")), actual);
    return actual;
}

// Called after the local certificate check. Recheck the exact bytes copied
// into the staging directory before passing them to Android Build Tools.
export function signLocal(root, { store, alias, storePass, keyPass }) {
    if (!store || !alias || !storePass) throw new Error("Keystore path, alias and store password are required.");
    const output = join(root, "signed");
    if (existsSync(output)) throw new Error("A signed folder already exists. Archive it before signing again.");
    const expected = preflight(root);
    store = resolve(store);
    requireOriginalKey(store, alias, storePass);
    const tools = buildTools();
    const stage = mkdtempSync(join(root, ".signing-"));
    try {
        const input = join(stage, sourceName);
        const apk = join(stage, outputName);
        writeFileSync(input, readFileSync(join(root, sourceName)), { flag: "wx" });
        matchInput(expected, describeInput(input));
        try {
            execFileSync(jdk("java"), ["-jar", join(tools, "lib", "apksigner.jar"), "sign",
                "--ks", store, "--ks-key-alias", alias, "--ks-pass", "env:CHATNOVA_STORE_PASSWORD",
                "--key-pass", "env:CHATNOVA_KEY_PASSWORD", "--in", input, "--out", apk], {
                env: { ...process.env, CHATNOVA_STORE_PASSWORD: storePass, CHATNOVA_KEY_PASSWORD: keyPass || storePass },
                stdio: "pipe"
            });
        } catch {
            throw new Error("Android signing failed. Check the key password and SDK installation.");
        }
        rmSync(input);
        align(apk, tools);
        const metadata = inspectApk(apk);
        writeReports(apk, metadata);
        verifyDownload(apk, apk);
        // Never carry over a previous publication report after signing again.
        rmSync(join(root, "verified", "CHATNOVA_ANDROID_RELEASE.json"), { force: true });
        renameSync(stage, output);
        return metadata;
    } finally {
        if (existsSync(stage)) rmSync(stage, { recursive: true, force: true });
    }
}

// Compare the anonymous GitHub download to the already verified local APK.
// No user credentials or signing environment are sent to either host.
export async function matchPublished(metadata, request = fetch) {
    let url = new URL(metadata.apkUrl);
    const signal = AbortSignal.timeout(90000);
    for (let hop = 0; hop < 5; hop++) {
        if (url.protocol !== "https:" || !official.has(url.hostname) || url.port || url.username || url.password) {
            throw new Error("Unexpected release download destination.");
        }
        const response = await request(url, { redirect: "manual", credentials: "omit", signal,
            headers: { "Accept-Encoding": "identity", "Cache-Control": "no-cache" } });
        if (response.status !== 200) {
            await response.body?.cancel();
            const location = response.headers.get("location");
            if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
                throw new Error("GitHub download returned HTTP " + response.status + ". Check the public release tag and filename.");
            }
            url = new URL(location, url);
            continue;
        }
        const hash = createHash("sha256");
        let size = 0;
        for await (const chunk of response.body) {
            size += chunk.byteLength;
            if (size > metadata.sizeBytes) throw new Error("Published APK exceeds the signed file size.");
            hash.update(chunk);
        }
        if (size !== metadata.sizeBytes || hash.digest("hex") !== metadata.sha256) {
            throw new Error("GitHub download differs from the signed APK. Stop the rollout.");
        }
        return;
    }
    throw new Error("Too many release redirects.");
}

export async function verifyPublished(root) {
    detectTools();
    const report = join(root, "verified", "CHATNOVA_ANDROID_RELEASE.json");
    rmSync(report, { force: true });
    const apk = join(root, "signed", outputName);
    if (!existsSync(apk)) throw new Error("Sign and test the APK before checking GitHub.");
    const metadata = verifyDownload(apk, apk);
    await matchPublished(metadata);
    mkdirSync(join(root, "verified"), { recursive: true });
    writeFileSync(report, JSON.stringify(metadata) + "\n", { flag: "wx" });
    return metadata;
}

export async function checkServer(root, request = fetch) {
    const { origin } = readJson(join(root, "deployment.json"));
    if (new URL(origin).origin !== origin || !origin.startsWith("https://")) throw new Error("Invalid API origin.");
    async function get(path, expected) {
        const response = await request(origin + path, {
            redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(90000)
        });
        if (!expected && response.status === 204) return null;
        if (response.status !== 200) throw new Error(path + " returned HTTP " + response.status);
        const data = await response.json();
        if (expected && data.status !== expected) throw new Error("Unexpected response from " + path);
        if (!expected && (!Number.isInteger(data.latestVersionCode) || typeof data.versionName !== "string")) {
            throw new Error("Invalid server version response.");
        }
        return data;
    }
    const [, , announced] = await Promise.all([get("/health/live", "live"),
        get("/health/ready", "ready"), get("/api/app/version")]);
    const report = join(root, "verified", "CHATNOVA_ANDROID_RELEASE.json");
    if (announced && announced.latestVersionCode > release.versionCode) throw new Error("A newer update is already live. Stop here.");
    if (announced?.latestVersionCode === release.versionCode && announced.versionName !== release.versionName) {
        throw new Error("The same version code is in use under a different name.");
    }
    if (existsSync(report)) {
        const expected = readJson(report);
        if (expected.latestVersionCode !== release.versionCode || !isDeepStrictEqual(announced, expected)) {
            throw new Error("Render does not match the verified GitHub release yet.");
        }
        return "Render is live and ready. The complete announcement matches the verified APK.";
    }
    const version = announced ? announced.versionName + " (code " + announced.latestVersionCode + ")" : "no update";
    return "Render is live and ready. It announces " + version + ". Signed asset comparison is pending.";
}

import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { build } from "vite";
import { checkPublicFiles } from "./releaseKit.mjs";
import { resolve } from "node:path";
import { clearGeneratedReports, requireOriginalKey, verifyRelease } from "./verifyRelease.mjs";

const task = process.argv[2] ?? "sync";
if (!["sync", "debug", "unsigned", "release"].includes(task)) throw new Error("Choose sync, debug, unsigned or release.");
if (task === "release" && ["STORE_FILE", "STORE_PASSWORD", "KEY_ALIAS", "KEY_PASSWORD"].some(
    name => !process.env["CHATNOVA_" + name])) throw new Error("Set the four CHATNOVA_ signing variables described in README.md.");
// The standalone kit is signed later on the owner's machine. Do not pass
// signing variables to Vite, Capacitor or Gradle for this target.
if (task === "unsigned") {
    for (const key of ["STORE_FILE", "STORE_PASSWORD", "KEY_ALIAS", "KEY_PASSWORD"]) {
        delete process.env["CHATNOVA_" + key];
    }
}
if (task === "release" || task === "unsigned") {
    checkPublicFiles("public");
    const firebase = JSON.parse(readFileSync("android/app/google-services.json", "utf8"));
    if (firebase.project_info?.project_id !== "chatnova-88e5e" ||
        !firebase.client?.some(row => row.client_info?.android_client_info?.package_name === "com.chatnova.app")) {
        throw new Error("Use the ChatNOVA Firebase Android app configuration for this release.");
    }
}
function run(command, args, options = {}) {
    const result = spawnSync(command, args, { stdio: "inherit", ...options });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}

if (task === "release") {
    requireOriginalKey(process.env.CHATNOVA_STORE_FILE, process.env.CHATNOVA_KEY_ALIAS, process.env.CHATNOVA_STORE_PASSWORD);
    clearGeneratedReports();
}
await build({ mode: "android" });
run(process.execPath, [resolve("node_modules/@capacitor/cli/bin/capacitor"), "sync", "android"]);
if (task !== "sync") {
    const target = task === "debug" ? "assembleDebug" : "assembleRelease";
    if (process.platform === "win32") run("cmd.exe", ["/d", "/c", "gradlew.bat", target], { cwd: "android" });
    else run("sh", ["gradlew", target], { cwd: "android" });
    if (task === "release") verifyRelease();
}

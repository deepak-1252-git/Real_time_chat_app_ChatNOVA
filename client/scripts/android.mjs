import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { build } from "vite";
import { resolve } from "node:path";
import { clearGeneratedReports, verifyRelease } from "./verifyRelease.mjs";

const task = process.argv[2] ?? "sync";
if (!["sync", "debug", "release"].includes(task)) throw new Error("Choose sync, debug or release.");
if (task === "release" && ["STORE_FILE", "STORE_PASSWORD", "KEY_ALIAS", "KEY_PASSWORD"].some(
    name => !process.env["CHATNOVA_" + name])) throw new Error("Set the four CHATNOVA_ signing variables described in README.md.");
if (task === "release") {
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

if (task === "release") clearGeneratedReports();
await build({ mode: "android" });
run(process.execPath, [resolve("node_modules/@capacitor/cli/bin/capacitor"), "sync", "android"]);
if (task !== "sync") {
    const target = task === "debug" ? "assembleDebug" : "assembleRelease";
    if (process.platform === "win32") run("cmd.exe", ["/d", "/c", "gradlew.bat", target], { cwd: "android" });
    else run("sh", ["gradlew", target], { cwd: "android" });
    if (task === "release") verifyRelease();
}

import { build } from "vite";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { checkPublicFiles, describeInput, detectTools, sourceName } from "./releaseKit.mjs";
import release from "../android/release.json" with { type: "json" };

const config = JSON.parse(readFileSync("capacitor.config.json", "utf8"));
const { origin, googleSignIn } = config.plugins.NativeSession;
if (!origin.startsWith("https://") || new URL(origin).origin !== origin) throw Error("Use the canonical API origin.");
const apk = resolve("android/app/build/outputs/apk/release", sourceName);
detectTools();
checkPublicFiles("public");
const input = describeInput(apk);
const parent = resolve("release-kits");
mkdirSync(parent, { recursive: true });
const kit = mkdtempSync(join(parent, "ChatNOVA-" + release.versionName + "-"));
const web = join(kit, "Web");
const android = join(kit, "Android");
const json = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + "\n");

// Build directly into the fresh static site. Never copy a previous dist,
// private environment files or the Android assets into the hosting folder.
Object.assign(process.env, {
    VERCEL: "1", VITE_API_URL: origin, VITE_SOCKET_URL: origin,
    VITE_WEB_SESSION_PROXY: "true", VITE_GOOGLE_SIGN_IN: String(googleSignIn === true)
});
await build({ mode: "production", envFile: false, build: { outDir: web, sourcemap: false } });
const { config: hosting } = await import("../vercel.ts");
json(join(web, "vercel.json"), hosting);
const source = readdirSync(join(web, "assets")).filter(name => name.endsWith(".js"))
    .map(file => readFileSync(join(web, "assets", file), "utf8")).join("\n");
if (!source.includes(origin) || source.includes("chatnova.android.purgePreviews")) {
    throw Error("Web build target does not match the release configuration.");
}

mkdirSync(join(android, "android"), { recursive: true });
mkdirSync(join(android, "scripts"));
copyFileSync(apk, join(android, sourceName));
copyFileSync("android/release.json", join(android, "android/release.json"));
for (const file of ["runKit.mjs", "releaseKit.mjs", "verifyRelease.mjs", "releaseMetadata.mjs"]) {
    copyFileSync(join("scripts", file), join(android, "scripts", file));
}
json(join(android, "input.json"), input);
json(join(android, "deployment.json"), { origin });
for (const [name, action] of Object.entries({ "1_Check": "check", "2_Sign": "sign", "3_Verify_GitHub": "verify", "4_Check_Render": "status" })) {
    writeFileSync(join(android, name + ".cmd"), [
        "@echo off", "setlocal", 'cd /d "%~dp0" || exit /b 1', "node scripts/runKit.mjs " + action,
        'set "result=%errorlevel%"', "echo.", "pause", "exit /b %result%", ""
    ].join("\r\n"));
}
copyFileSync("../docs/RELEASE_KIT.md", join(kit, "START_HERE.md"));
execFileSync(process.execPath, ["scripts/runKit.mjs", "check"], { cwd: android, stdio: "inherit" });
console.log("Local release kit ready at", kit);
console.log("Only deploy the Web subfolder. Keep Android and signing materials local.");

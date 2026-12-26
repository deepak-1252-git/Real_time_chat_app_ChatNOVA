import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { checkServer, preflight, signLocal, verifyPublished } from "./releaseKit.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const task = process.argv[2];
const pathOnly = value => value.trim().replace(/^"(.*)"$/, "$1");

async function credentials() {
    const env = process.env;
    const configured = [env.CHATNOVA_STORE_FILE, env.CHATNOVA_KEY_ALIAS, env.CHATNOVA_STORE_PASSWORD, env.CHATNOVA_KEY_PASSWORD];
    if (configured.every(Boolean)) {
        const [store, alias, storePass, keyPass] = configured;
        return { store, alias, storePass, keyPass };
    }

    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Run Sign.cmd in a local terminal.");
    // The terminal is in raw mode. Suppress the readline redraw while
    // entering secrets. Neither password is placed in a command argument.
    let silent = false;
    const output = new Writable({ write(chunk, encoding, done) {
        if (silent) done();
        else process.stdout.write(chunk, encoding, done);
    }});
    const terminal = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
    terminal.on("SIGINT", () => terminal.close());
    async function password(prompt) {
        process.stdout.write(prompt);
        silent = true;
        try { return await terminal.question(""); }
        finally { silent = false; process.stdout.write("\n"); }
    }
    try {
        const store = pathOnly(await terminal.question("Original keystore path (.p12, .jks or .keystore): "));
        if (!store || !existsSync(store)) throw new Error("Keystore file not found.");
        const alias = (await terminal.question("Original key alias: ")).trim();
        const storePass = await password("Keystore password (hidden): ");
        const keyPass = await password("Key password (hidden, Enter for same): ");
        return { store, alias, storePass, keyPass };
    } finally { terminal.close(); }
}

try {
    if (task === "status") {
        console.log(await checkServer(root));
    } else if (task === "verify") {
        const result = await verifyPublished(root);
        console.log("GitHub matches the signed APK.", result.versionName, result.sha256);
        console.log("Ready for Render. Use verified/CHATNOVA_ANDROID_RELEASE.json.");
    } else if (task === "check" || task === "sign") {
        const input = preflight(root);
        console.log("Unsigned APK checked.", input.versionName, "code", input.latestVersionCode);
        console.log("Input SHA-256", input.sha256);
        console.log("Required certificate", input.signer);
        if (task === "sign") {
            if (existsSync(join(root, "signed"))) throw new Error("Archive the existing signed folder first.");
            const result = signLocal(root, await credentials());
            console.log("Signed and verified. Test signed/app-release.apk on both phones before uploading.");
            console.log("APK SHA-256", result.sha256);
            console.log("Expected GitHub URL", result.apkUrl);
        }
    } else {
        throw new Error("Choose check, sign, verify or status.");
    }
} catch (error) {
    console.error("Stopped.", error.message);
    process.exitCode = 1;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

function readConfig(enabled, origin) {
    const json = execFileSync(process.execPath, [
        "--input-type=module", "-e",
        'import { config } from "./vercel.ts"; process.stdout.write(JSON.stringify(config));'
    ], {
        cwd: new URL("../", import.meta.url),
        env: { ...process.env, VITE_WEB_SESSION_PROXY: enabled, VITE_API_URL: origin },
        stdio: ["ignore", "pipe", "pipe"]
    });
    return JSON.parse(json);
}

const spa = { source: "/(.*)", destination: "/index.html" };

test("the session rewrite precedes the SPA fallback and uses the deployed API origin", () => {
    assert.deepEqual(readConfig("true", "https://backend.example.test/").rewrites, [
        { source: "/api/auth/web/:path*", destination: "https://backend.example.test/api/auth/web/:path*" },
        spa
    ]);
});

test("direct API mode retains SPA routing", () => {
    assert.deepEqual(readConfig("false", "").rewrites, [spa]);
});

test("proxy mode requires an HTTPS origin without credentials, a path or a query", () => {
    for (const origin of ["", "http://api.example.test", "https://api.example.test/api",
        "https://*.example.test", "https://user@api.example.test", "https://api.example.test?path=api"]) {
        assert.throws(() => readConfig("true", origin), /Set VITE_API_URL/);
    }
});

import { sessionProxyEnabled } from "./sessionProxy.mjs";
import { defineConfig, loadEnv } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const target = env.DEV_API_TARGET || "http://127.0.0.1:5000";
    const android = mode === "android";
    const native = android && JSON.parse(readFileSync("capacitor.config.json", "utf8")).plugins.NativeSession;
    const origin = native && native.origin;
    const google = env.VITE_GOOGLE_SIGN_IN ?? (native?.googleSignIn === true ? "true" : "false");
    if (android && (!/^https:\/\/[^\s/?#@\\]+$/.test(origin) || new URL(origin).origin !== origin)) {
        throw new Error("Set NativeSession.origin to the canonical HTTPS backend origin.");
    }
    return {
        // Capacitor must never replace the web host's dist/index.html.
        build: { outDir: android ? "dist-android" : "dist" },
        plugins: [react(), android && {
            name: "android-startup",
            transformIndexHtml: { order: "pre", handler: html => html.replace("/src/main.jsx", "/src/android/bootstrap.js") }
        }],
        define: android ? {
            "import.meta.env.VITE_API_URL": JSON.stringify(origin),
            "import.meta.env.VITE_SOCKET_URL": JSON.stringify(origin),
            "import.meta.env.VITE_GOOGLE_SIGN_IN": JSON.stringify(google),
            "import.meta.env.VITE_WEB_SESSION_PROXY": JSON.stringify("false")
        } : {
            "import.meta.env.VITE_WEB_SESSION_PROXY": JSON.stringify(String(sessionProxyEnabled(env))),
            "import.meta.env.VITE_SOCKET_URL": JSON.stringify(env.VITE_SOCKET_URL ||
                (sessionProxyEnabled(env) ? env.VITE_API_URL : undefined)) ?? "undefined",
            "import.meta.env.VITE_GOOGLE_SIGN_IN": JSON.stringify(google),
            "import.meta.env.VITE_API_URL": JSON.stringify((env.VITE_API_URL || "").replace(/\/$/, "")) },
        server: { proxy: { "/api": target, "/socket.io": { target, ws: true } } }
    };
});

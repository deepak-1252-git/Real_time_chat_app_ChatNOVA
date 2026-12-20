import { defineConfig, loadEnv } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const target = env.DEV_API_TARGET || "http://127.0.0.1:5000";
    const android = mode === "android";
    const origin = android && JSON.parse(readFileSync("capacitor.config.json", "utf8")).plugins.NativeSession.origin;
    if (android && (!/^https:\/\/[^\s/?#@\\]+$/.test(origin) || new URL(origin).origin !== origin)) {
        throw new Error("Set NativeSession.origin to the canonical HTTPS backend origin.");
    }
    return {
        plugins: [react(), android && {
            name: "android-startup",
            transformIndexHtml: { order: "pre", handler: html => html.replace("/src/main.jsx", "/src/android/bootstrap.js") }
        }],
        define: android ? {
            "import.meta.env.VITE_API_URL": JSON.stringify(origin),
            "import.meta.env.VITE_SOCKET_URL": JSON.stringify(origin),
            "import.meta.env.VITE_GOOGLE_SIGN_IN": JSON.stringify(env.VITE_GOOGLE_SIGN_IN || "true"),
            "import.meta.env.VITE_WEB_SESSION_PROXY": JSON.stringify("false")
        } : { "import.meta.env.VITE_API_URL": JSON.stringify((env.VITE_API_URL || "").replace(/\/$/, "")) },
        server: { proxy: { "/api": target, "/socket.io": { target, ws: true } } }
    };
});

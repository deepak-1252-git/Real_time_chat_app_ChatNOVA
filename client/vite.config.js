import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const target = env.DEV_API_TARGET || "http://127.0.0.1:5000";
    return {
        plugins: [react()],
        define: { "import.meta.env.VITE_API_URL": JSON.stringify((env.VITE_API_URL || "").replace(/\/$/, "")) },
        server: { proxy: { "/api": target, "/socket.io": { target, ws: true } } }
    };
});

import { sessionProxyEnabled } from "./sessionProxy.mjs";

const rewrites = [];
if (sessionProxyEnabled(process.env)) {
    const target = process.env.VITE_API_URL;
    if (!target || !/^https:\/\/[^\s/@*?#\\]+\/?$/i.test(target)) {
        throw new Error("Set VITE_API_URL to your backend HTTPS origin when enabling the web session proxy.");
    }
    const origin = new URL(target).origin;
    rewrites.push({
        source: "/api/auth/web/:path*",
        destination: origin + "/api/auth/web/:path*"
    });
}
rewrites.push({ source: "/(.*)", destination: "/index.html" });

export const config = { rewrites };

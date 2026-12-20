const { readReviewers } = require("./reviewers");
const { isIP } = require("node:net");

function parseWebOrigins(value, production) {
    if (!value || !value.trim()) throw new Error("Set FRONTEND_URL to the browser app's origin.");

    return value.split(",").map((entry) => {
        const input = entry.trim();
        if (!/^https?:\/\/[^\s/?#@*\\]+\/?$/i.test(input)) {
            throw new Error("Use exact HTTP(S) origins in FRONTEND_URL, without credentials, paths or wildcards.");
        }
        let url;
        try {
            url = new URL(input);
        } catch {
            throw new Error("FRONTEND_URL contains an invalid browser origin.");
        }
        if (production && url.protocol !== "https:") throw new Error("Production browser origins must use HTTPS.");
        return url.origin;
    });
}

function readRuntimeConfig(env) {
    if (!/^mongodb(?:\+srv)?:\/\/[^\s]+$/.test(env.MONGO_URI || "")) {
        throw new Error("Set MONGO_URI to a MongoDB connection string.");
    }
    if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET.trim(), "utf8") < 32) {
        throw new Error("Set JWT_SECRET to a randomly generated secret of at least 32 bytes.");
    }
    const portValue = env.PORT ?? "5000";
    const port = Number(portValue);
    if (!/^\d+$/.test(portValue) || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("PORT must be an integer from 1 to 65535.");
    }
    const webAccessSeconds = Number(env.WEB_ACCESS_SECONDS ?? 900);
    if (!Number.isInteger(webAccessSeconds) || webAccessSeconds < 15 || webAccessSeconds > 900) {
        throw new Error("WEB_ACCESS_SECONDS must be an integer from 15 to 900.");
    }
    const legacyLogin = env.LEGACY_LOGIN_ENABLED ?? "true";
    if (!["true", "false"].includes(legacyLogin)) {
        throw new Error("LEGACY_LOGIN_ENABLED must be true or false.");
    }
    if (env.FCM_PROJECT_ID && !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(env.FCM_PROJECT_ID)) {
        throw new Error("Use the Firebase project ID in FCM_PROJECT_ID.");
    }
    const webOrigins = new Set(parseWebOrigins(env.FRONTEND_URL, env.NODE_ENV === "production"));
    const trustedProxies = (env.TRUSTED_PROXY_IPS || "").split(",").map(s => s.trim()).filter(Boolean);
    if (trustedProxies.some(ip => !isIP(ip))) throw new Error("TRUSTED_PROXY_IPS accepts exact proxy IP addresses.");
    const production = env.NODE_ENV === "production";
    const mailPort = Number(env.MAILPIT_PORT ?? 8025);
    if (production && (!env.RESEND_API_KEY?.trim() || !env.MAIL_FROM?.trim())) {
        throw new Error("Production signup mail requires RESEND_API_KEY and MAIL_FROM.");
    }
    if (!production && (!Number.isInteger(mailPort) || mailPort < 1 || mailPort > 65535)) {
        throw new Error("MAILPIT_PORT must be a valid loopback port.");
    }
    // Native clients and probes may omit Origin. All protected actions still require authentication.
    return { reviewers: readReviewers(env.REVIEWER_TOTP_KEYS), trustedProxies, signupOrigin: [...webOrigins][0], mail: { production, port: mailPort }, port, webAccessSeconds, legacyLoginEnabled: legacyLogin === "true", mongoUri: env.MONGO_URI, isWebOrigin: origin => webOrigins.has(origin),
        isAllowedOrigin: origin => origin === undefined || origin === "https://localhost" || webOrigins.has(origin) };
}

module.exports = { readRuntimeConfig };

const fs = require("node:fs");
const { createPrivateKey } = require("node:crypto");

const projectId = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

// Run once at startup. Missing/bad push settings must not take chat offline.
// Keep the provider's exception, credential contents and path out of logs.
function checkConfig(env, read = fs.readFileSync) {
    if (!env.FCM_PROJECT_ID) return "DISABLED";
    if (!projectId.test(env.FCM_PROJECT_ID)) return "INVALID_PROJECT";
    const path = env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!path) return env.RENDER === "true" ? "NO_SECRET_FILE" : "ADC";
    try {
        const file = JSON.parse(read(path, "utf8"));
        if (file.type !== "service_account") return "INVALID_CREDENTIAL";
        if (String(file.private_key_id).toLowerCase().startsWith("d0476c29")) return "ROTATION_REQUIRED";
        if (file.project_id !== env.FCM_PROJECT_ID) return "PROJECT_MISMATCH";
        if (!file.client_email || !file.private_key_id || !file.private_key ||
            createPrivateKey(file.private_key).asymmetricKeyType !== "rsa") return "INVALID_CREDENTIAL";
        return "READY";
    } catch {
        return "INVALID_CREDENTIAL";
    }
}

const known = new Set(["UNREGISTERED", "INVALID_ARGUMENT", "SENDER_ID_MISMATCH", "QUOTA_EXCEEDED",
    "UNAVAILABLE", "INTERNAL", "THIRD_PARTY_AUTH_ERROR", "UNSPECIFIED_ERROR", "PERMISSION_DENIED",
    "UNAUTHENTICATED", "NOT_FOUND", "RESOURCE_EXHAUSTED", "DEADLINE_EXCEEDED"]);
function errorCode(error) {
    const detail = error?.response?.data?.error;
    const entries = Array.isArray(detail?.details) ? detail.details : [];
    for (const entry of entries) if (known.has(entry?.errorCode)) return entry.errorCode;
    return known.has(detail?.status) ? detail.status : "UNKNOWN";
}

module.exports = { checkConfig, errorCode };

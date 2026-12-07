const { createHash } = require("node:crypto");

function readReviewers(value) {
    const reviewers = new Map();
    if (!value) return reviewers;
    const invalid = () => new Error("REVIEWER_TOTP_KEYS must map unique account IDs to distinct 32-character Base32 keys.");
    let pairs;
    try { pairs = JSON.parse(value); } catch { throw invalid(); }
    if (!pairs || typeof pairs !== "object" || Array.isArray(pairs)) throw invalid();
    const used = new Set();
    for (const [id, secret] of Object.entries(pairs)) {
        if (!/^[0-9a-f]{24}$/.test(id) || typeof secret !== "string" ||
            !/^[A-Z2-7]{32}$/.test(secret) || used.has(secret)) throw invalid();
        used.add(secret);
        reviewers.set(id, { secret, tag: createHash("sha256").update(secret).digest("hex") });
    }
    return reviewers;
}
module.exports = { readReviewers };

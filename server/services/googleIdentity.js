const { createHash, randomBytes } = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");
const GoogleChallenge = require("../models/GoogleChallenge");

const client = new OAuth2Client();
const lifetime = 10 * 60_000;

function challengeId(binding, nonce) {
    return createHash("sha256").update(JSON.stringify([binding, nonce])).digest("hex");
}

async function issueChallenge(binding) {
    const nonce = randomBytes(32).toString("base64url");
    await GoogleChallenge.create({ _id: challengeId(binding, nonce), expiresAt: new Date(Date.now() + lifetime) });
    return { clientId: process.env.GOOGLE_CLIENT_ID, nonce };
}

async function verifyIdentity(credential, binding) {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience || !binding || typeof credential !== "string" || !credential || credential.length > 8192) return null;
    let identity;
    try {
        const ticket = await client.verifyIdToken({ idToken: credential, audience });
        identity = ticket.getPayload();
    } catch {
        return null;
    }
    if (typeof identity?.sub !== "string" || !identity.sub || identity.sub.length > 255 ||
        typeof identity.email !== "string" || identity.email.length > 254 || identity.email_verified !== true ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email) ||
        typeof identity.nonce !== "string" || !/^[\w-]{43}$/.test(identity.nonce) ||
        !Number.isFinite(identity.exp) || identity.exp * 1000 <= Date.now()) return null;

    // A signed token may only complete the action and browser/session that requested it, once.
    const used = await GoogleChallenge.findOneAndDelete({
        _id: challengeId(binding, identity.nonce), expiresAt: { $gt: new Date() }
    });
    if (!used) return null;
    const email = identity.email.toLowerCase();
    const managed = typeof identity.hd === "string" && identity.hd.trim().length > 0;
    return { sub: identity.sub, email, authoritative: email.endsWith("@gmail.com") || managed };
}

module.exports = { issueChallenge, verifyIdentity, lifetime };

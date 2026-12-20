const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const DeviceSession = require("../models/DeviceSession");
const User = require("../models/userModel");

const SESSION_SECONDS = 7 * 24 * 60 * 60;
const ISSUER = "chatnova";
const AUDIENCE = "chatnova-api";

function platformLabel(userAgent = "") {
    if (/android/i.test(userAgent)) return "Android";
    if (/iPhone|iPad|iPod/i.test(userAgent)) return "iOS";
    if (/Windows/i.test(userAgent)) return "Windows";
    if (/Macintosh|Mac OS X/i.test(userAgent)) return "macOS";
    if (/Linux/i.test(userAgent)) return "Linux";
    return "Unknown";
}

function browserLabel(agent = "") {
    if (/Edg(?:e|A|iOS)?\//i.test(agent)) return "Edge";
    if (/OPR\//i.test(agent)) return "Opera";
    if (/Firefox\/|FxiOS\//i.test(agent)) return "Firefox";
    if (/Chrome\/|CriOS\//i.test(agent)) return "Chrome";
    if (/Version\/.+Safari\//i.test(agent)) return "Safari";
    return undefined;
}

async function issueDeviceSession(userId, userAgent, authVersion = 0) {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + SESSION_SECONDS;
    const session = new DeviceSession({ userId, authVersion, platform: platformLabel(userAgent), browser: browserLabel(userAgent), expiresAt: new Date(exp * 1000) });
    const token = jwt.sign({ userId: String(userId), sid: String(session._id), iat, exp }, process.env.JWT_SECRET, {
        algorithm: "HS256", issuer: ISSUER, audience: AUDIENCE
    });
    await session.save();
    return token;
}

function verifyClaims(token) {
    if (typeof token !== "string" || !token) return null;
    let claims;
    try {
        claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch (error) {
        if (error instanceof jwt.JsonWebTokenError) return null;
        throw error;
    }
    if (!claims || typeof claims !== "object" || !mongoose.isObjectIdOrHexString(claims.userId) ||
        !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
        claims.iat > Math.floor(Date.now() / 1000) || claims.exp <= claims.iat ||
        claims.exp - claims.iat > SESSION_SECONDS) return null;

    if (claims.iss === ISSUER && claims.aud === AUDIENCE && mongoose.isObjectIdOrHexString(claims.sid)) {
        const auth = { userId: claims.userId, sessionId: claims.sid, expiresAt: claims.exp * 1000 };
        if (claims.kind === "web-access") auth.web = true;
        if (claims.kind === "mobile-access") auth.mobile = true;
        return auth;
    }
    // Step 01 signed exactly these three claims. Preserve only its original lifetime.
    if (Object.keys(claims).every((key) => ["userId", "iat", "exp"].includes(key))) {
        return { userId: claims.userId, sessionId: null, expiresAt: claims.exp * 1000 };
    }
    return null;
}

function authenticateAccessToken(token) {
    return loadActiveIdentity(verifyClaims(token));
}

async function loadActiveIdentity(auth) {
    if (!auth) return null;
    // Checking the account also covers deletion that races with an in-flight login.
    const accountLookup = User.findById(auth.userId).select("authVersion").lean();
    if (!auth.sessionId) {
        const account = await accountLookup;
        return account && !account.authVersion && auth.expiresAt > Date.now() ? auth : null;
    }

    const [account, session] = await Promise.all([
        accountLookup,
        DeviceSession.findOne({ _id: auth.sessionId, userId: auth.userId, revokedAt: null })
            .select("expiresAt authVersion").lean()
    ]);
    if (!account || !session || (session.authVersion ?? 0) !== (account.authVersion ?? 0)) return null;
    auth.authVersion = account.authVersion ?? 0;
    auth.expiresAt = Math.min(auth.expiresAt, session.expiresAt.getTime());
    return auth.expiresAt > Date.now() ? auth : null;
}

module.exports = { issueDeviceSession, authenticateAccessToken, verifyClaims, loadActiveIdentity, platformLabel, browserLabel };

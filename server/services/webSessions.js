const { createHash, createHmac, timingSafeEqual } = require("node:crypto");
const jwt = require("jsonwebtoken");
const DeviceSession = require("../models/DeviceSession");
const User = require("../models/userModel");
const { platformLabel, browserLabel } = require("./deviceSessions");

const REMEMBERED_SECONDS = 30 * 86400;
const BROWSER_SESSION_SECONDS = 7 * 86400;
const RETRY_WINDOW_MS = 10000;

function refreshValue(id, version, mobile) {
    const sequence = id + "." + version;
    const tag = createHmac("sha256", process.env.JWT_SECRET)
        .update("ChatNOVA/" + (mobile ? "android" : "web") + "-refresh/v1:" + sequence).digest("base64url");
    return sequence + "." + tag;
}

function verifiedRefresh(value, mobile) {
    const parts = typeof value === "string" && /^([a-f0-9]{24})\.(0|[1-9]\d{0,9})\.[\w-]{43}$/.exec(value);
    if (!parts) return null;
    const [, id, counter] = parts;
    const expected = refreshValue(id, Number(counter), mobile);
    return timingSafeEqual(Buffer.from(value), Buffer.from(expected)) ? { id, version: Number(counter) } : null;
}

const digest = (value) => createHash("sha256").update(value).digest("hex");

function credentials(session, accessSeconds) {
    const iat = Math.floor(Date.now() / 1000);
    const exp = Math.min(iat + accessSeconds, Math.floor(session.expiresAt.getTime() / 1000));
    if (exp <= iat) return null;
    const token = jwt.sign({ userId: String(session.userId), sid: String(session._id), kind: session.mobile ? "mobile-access" : "web-access", iat, exp },
        process.env.JWT_SECRET, { algorithm: "HS256", issuer: "chatnova", audience: "chatnova-api" });
    return { token, accessExpiresAt: exp * 1000, refresh: refreshValue(session._id, session.refreshVersion, session.mobile),
        expiresAt: session.expiresAt, persistent: session.persistent, userId: String(session.userId) };
}

async function createWebSession(userId, agent, persistent, accessSeconds, authVersion = 0, mobile = false) {
    const lifetime = persistent ? REMEMBERED_SECONDS : BROWSER_SESSION_SECONDS;
    const session = new DeviceSession({ userId, authVersion, mobile,
        platform: mobile ? "Android" : platformLabel(agent), browser: mobile ? "ChatNOVA" : browserLabel(agent),
        persistent, refreshVersion: 0,
        expiresAt: new Date((Math.floor(Date.now() / 1000) + lifetime) * 1000) });
    session.refreshDigest = digest(refreshValue(session._id, 0, mobile));
    await session.save();
    return credentials(session, accessSeconds);
}

async function rotateWebSession(value, accessSeconds, onRevoke, mobile = false) {
    const input = verifiedRefresh(value, mobile);
    if (!input) return null;
    const active = { _id: input.id, mobile: mobile ? true : { $ne: true }, revokedAt: null, expiresAt: { $gt: new Date() } };
    // Concurrent compare-and-swap losers re-read the winner's generation.
    for (let attempt = 0; attempt < 3; attempt++) {
        const session = await DeviceSession.findOne(active).lean();
        if (!session || !Number.isInteger(session.refreshVersion) || input.version > session.refreshVersion) return null;
        const recent = session.rotatedAt && Date.now() - session.rotatedAt.getTime() < RETRY_WINDOW_MS;
        const current = input.version === session.refreshVersion;
        const retry = recent && input.version === session.refreshVersion - 1;
        if (!current && !retry) {
            await DeviceSession.updateOne({ ...active, refreshVersion: { $gt: input.version } }, { $set: { revokedAt: new Date() }, $unset: { pushToken: 1 } });
            onRevoke(input.id);
            return null;
        }
        if (current && digest(value) !== session.refreshDigest) return null;
        const account = await User.findById(session.userId).select("authVersion").lean();
        if (!account || (account.authVersion ?? 0) !== (session.authVersion ?? 0)) return null;
        if (recent) return credentials(session, accessSeconds);
        const next = session.refreshVersion + 1;
        const updated = await DeviceSession.findOneAndUpdate({ ...active, refreshVersion: session.refreshVersion,
            refreshDigest: session.refreshDigest }, { $set: { refreshVersion: next, refreshDigest: digest(refreshValue(input.id, next, mobile)),
            rotatedAt: new Date() } }, { returnDocument: "after" }).lean();
        if (updated) return credentials(updated, accessSeconds);
    }
    throw new Error("Concurrent session update");
}

async function endWebSession(value, onRevoke, mobile = false) {
    const input = verifiedRefresh(value, mobile);
    if (!input) return;
    await DeviceSession.updateOne({ _id: input.id, refreshVersion: { $gte: input.version }, revokedAt: null },
        { $set: { revokedAt: new Date() }, $unset: { pushToken: 1 } });
    onRevoke(input.id);
}

module.exports = { createWebSession, rotateWebSession, endWebSession };

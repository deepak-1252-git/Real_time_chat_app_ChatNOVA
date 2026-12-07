const { createHash, randomBytes } = require("node:crypto");
const { TOTP } = require("otpauth");
const Access = require("../models/ReviewAccess");

const windowMs = 5 * 60000, grantMs = 10 * 60000;
const digest = key => createHash("sha256").update(key).digest("hex");
function matchStep(secret, token, now) {
    if (typeof token !== "string" || !/^\d{6}$/.test(token)) return null;
    const otp = new TOTP({ secret, algorithm: "SHA1", digits: 6, period: 30 });
    const delta = otp.validate({ token, timestamp: now, window: 1 });
    return delta === null ? null : Math.floor(now / 30000) + delta;
}
async function reserveAttempt(id, now) {
    try {
        await Access.updateOne({ _id: id }, { $setOnInsert: { windowStart: now, attempts: 0, lastStep: -1 } }, { upsert: true });
    } catch (err) { if (err.code !== 11000) throw err; }
    await Access.updateOne({ _id: id, windowStart: { $lte: new Date(+now - windowMs) } },
        { $set: { windowStart: now, attempts: 0 } });
    return (await Access.updateOne({ _id: id, attempts: { $lt: 5 } }, { $inc: { attempts: 1 } })).modifiedCount === 1;
}
async function unlock(req, res) {
    const id = req.user.userId, now = new Date();
    if (!await reserveAttempt(id, now)) return res.status(429).json({ message: "Too many attempts. Try again in five minutes." });
    const step = matchStep(req.reviewer.secret, req.body?.code, +now);
    const denied = () => res.status(403).json({ code: "invalid_code", message: "Enter a fresh authenticator code." });
    if (step === null) return denied();
    const key = randomBytes(32).toString("base64url"), until = new Date(+now + grantMs);
    const result = await Access.updateOne({ _id: id, lastStep: { $lt: step } }, { $set: {
        lastStep: step, session: req.user.sessionId, keyHash: digest(key), seedTag: req.reviewer.tag, until
    } });
    if (!result.modifiedCount) return denied();
    return res.json({ key, until, serverTime: +now });
}
function proofFilter(req) {
    const key = req.get("X-ChatNOVA-Review");
    if (typeof key !== "string" || !/^[\w-]{43}$/.test(key)) return null;
    return { _id: req.user.userId, session: req.user.sessionId, keyHash: digest(key), seedTag: req.reviewer.tag,
        until: { $gt: new Date() } };
}
async function verified(req, res, next) {
    const filter = proofFilter(req);
    if (!filter || !await Access.exists(filter)) {
        return res.status(403).json({ code: "review_locked", message: "Verify your authenticator to review cases." });
    }
    next();
}
async function lock(req, res) {
    const filter = proofFilter(req);
    if (filter) await Access.updateOne(filter, { $unset: { keyHash: 1, session: 1, until: 1 } });
    res.sendStatus(204);
}
module.exports = { unlock, lock, verified, matchStep };

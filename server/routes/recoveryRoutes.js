const { setTimeout: delay } = require("node:timers/promises");
const { performance } = require("node:perf_hooks");
const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/userModel");
const { allowed } = require("../middleware/signupQuota");
const { queuePasswordCode, digest, verifyCode, sendProof } = require("../services/emailCodes");
const router = express.Router();
const invalid = res => res.status(400).json({ message: "Verification is invalid, expired or already used. Request a new code." });

router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!await allowed("reset-ip/" + req.ip, 80)) return res.status(429).json({ message: "Too many requests. Try later." });
    next();
});
router.post("/start", async (req, res) => {
    const started = performance.now();
    const value = req.body?.email;
    if (typeof value !== "string" || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
        return res.status(400).json({ message: "Enter a valid email address." });
    }
    const email = value.trim().toLowerCase();
    if (await allowed("reset-mail/" + email, 5)) await queuePasswordCode("recovery", { email, emailVerifiedAt: { $type: "date" } });
    // Keep normal mailbox lookup/queue differences outside the visible response time.
    await delay(Math.max(0, 200 - (performance.now() - started)));
    res.status(202).json({ message: "If this address belongs to a verified account, a six-digit code will arrive shortly." });
});
router.post("/verify", async (req, res) => {
    const email = req.body?.email;
    if (typeof email !== "string" || email.length > 254) return sendProof(res, null);
    const proof = await verifyCode("recovery", { email: email.trim().toLowerCase(), emailVerifiedAt: { $type: "date" } }, req.body.code);
    return sendProof(res, proof);
});
router.post("/confirm", async (req, res) => {
    const { id, token, password } = req.body || {};
    if (typeof id !== "string" || !/^[a-f\d]{24}$/.test(id) || typeof token !== "string" || !/^[\w-]{43}$/.test(token)) return invalid(res);
    if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password) > 72) {
        return res.status(400).json({ message: "Use at least 8 characters and at most 72 UTF-8 bytes." });
    }
    const valid = { _id: id, emailVerifiedAt: { $type: "date" }, "recovery.digest": digest(token) };
    const account = await User.findOne({ ...valid, "recovery.expiresAt": { $gt: new Date() } }).select("password").lean();
    if (!account) return invalid(res);
    if (account.password && await bcrypt.compare(password, account.password)) return res.status(400).json({ message: "Choose a different password." });
    const hash = await bcrypt.hash(password, 12);
    const updated = await User.findOneAndUpdate({ ...valid, password: account.password ?? null, "recovery.expiresAt": { $gt: new Date() } },
        { $set: { password: hash, resetNoticeAt: new Date() }, $inc: { authVersion: 1 }, $unset: { recovery: 1, passwordChange: 1 } },
        { returnDocument: "after" }).select("authVersion").lean();
    if (!updated) return invalid(res);
    req.app.locals.disconnectRecoveredAccount(id, updated.authVersion);
    res.status(200).json({ message: "Password reset. Sign in with your new password." });
});
router.use((_err, _req, res, _next) => res.status(503).json({ message: "Recovery is temporarily unavailable. Try again." }));
module.exports = router;

const { setTimeout: delay } = require("node:timers/promises");
const { performance } = require("node:perf_hooks");
const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/userModel");
const Ticket = require("../models/SignupTicket");
const { queueSignup, digest, verifyCode, sendProof } = require("../services/emailCodes");
const { allowed } = require("../middleware/signupQuota");
const router = express.Router();
const mailbox = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const accepted = { message: "If this email can be registered, a six-digit verification code will arrive shortly." };
router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const email = req.body?.email;
    if (typeof email !== "string" || email.length > 254 || !mailbox.test(email.trim())) {
        return res.status(400).json({ message: "Enter a valid email address." });
    }
    req.signupEmail = email.trim().toLowerCase();
    if (!await allowed("ip/" + req.ip, 80)) return res.status(429).json({ message: "Too many requests. Try later." });
    next();
});
router.post("/start", async (req, res) => {
    const started = performance.now();
    const email = req.signupEmail;
    if (await allowed("mail/" + email, 5) && !await User.exists({ email }).collation({ locale: "en", strength: 2 })) {
        await queueSignup(email);
    }
    // Give existing and eligible mailboxes the same minimum response time.
    await delay(Math.max(0, 200 - (performance.now() - started)));
    res.status(202).json(accepted);
});
router.post("/verify", async (req, res) => {
    const proof = await verifyCode("signup", { _id: req.signupEmail }, req.body.code);
    return sendProof(res, proof);
});
router.post("/confirm", async (req, res) => {
    const { token, username, password, bio = "" } = req.body;
    if (typeof bio !== "string" || bio.length > 120) {
        return res.status(400).json({ message: "Use a chat bio of up to 120 characters." });
    }
    if (typeof username !== "string" || !/^[a-zA-Z0-9_]{3,20}$/.test(username) ||
        typeof password !== "string" || password.length < 8 || Buffer.byteLength(password) > 72) {
        return res.status(400).json({ message: "Use a 3–20 character username and a password of at least 8 characters, up to 72 bytes." });
    }
    const invalid = () => res.status(400).json({ message: "Verification expired or was already used. Request a new code." });
    if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) return invalid();
    const selector = { _id: req.signupEmail, digest: digest(token) };
    if (!await Ticket.exists({ ...selector, expiresAt: { $gt: new Date() } })) return invalid();
    if (await User.exists({ username })) return res.status(409).json({ message: "That username is taken. Choose another." });
    const hashed = await bcrypt.hash(password, 10);
    // Only one confirmation wins, including requests handled on different API instances.
    const used = await Ticket.findOneAndDelete({ ...selector, expiresAt: { $gt: new Date() } });
    if (!used) return invalid();
    try {
        await User.create({ username, email: used._id, password: hashed, bio: bio.trim(), emailVerifiedAt: new Date() });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: "Account details already in use. Sign in or request another code." });
        return res.status(503).json({ message: "Account creation could not be confirmed. Try signing in or request another code." });
    }
    res.status(201).json({ message: "Email verified. You can now sign in." });
});
router.use((_err, _req, res, _next) => res.status(503).json({ message: "Verification is temporarily unavailable. Try again." }));
module.exports = router;

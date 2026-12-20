const { randomBytes } = require("node:crypto");
const User = require("../models/userModel");
const SignupTicket = require("../models/SignupTicket");
const { allowed } = require("../middleware/signupQuota");
const { issueChallenge, verifyIdentity, lifetime } = require("../services/googleIdentity");
const { completeWebLogin } = require("./webAuthController");

const browserCookie = "cn_google_browser";
const unavailable = res => res.status(503).json({ message: "Google sign-in is unavailable. Please try again later." });

function readBrowser(req) {
    const entries = (req.headers.cookie || "").split(";").map(s => s.trim())
        .filter(s => s.startsWith(browserCookie + "="));
    if (entries.length !== 1) return null;
    const value = entries[0].slice(browserCookie.length + 1);
    return /^[\w-]{43}$/.test(value) ? value : null;
}

async function begin(req, res) {
    if (!process.env.GOOGLE_CLIENT_ID) return unavailable(res);
    try {
        if (!await allowed("google-begin/" + req.ip, 1800)) {
            return res.status(429).json({ message: "Too many Google sign-in requests. Try again later." });
        }
        // Tabs share a browser binding, but each button gets a distinct one-use nonce.
        const browser = readBrowser(req) || randomBytes(32).toString("base64url");
        const challenge = await issueChallenge("login/" + browser);
        res.cookie(browserCookie, browser, {
            path: "/api/auth/web/google", httpOnly: true, sameSite: "strict",
            secure: process.env.NODE_ENV === "production", maxAge: lifetime
        });
        return res.json(challenge);
    } catch {
        return unavailable(res);
    }
}

async function resolveAccount({ email, sub }) {
    // A duplicate-key race may come from another signup or an already-bound Google ID.
    for (let attempt = 0; attempt < 3; attempt++) {
        const linked = await User.findOne({ googleSubject: sub });
        if (linked) return linked.emailVerifiedAt && linked.email.toLowerCase() === email ? linked : null;

        const matches = await User.find({ email }).collation({ locale: "en", strength: 2 })
            .select("+googleSubject").limit(2);
        const [existing] = matches;
        try {
            if (!existing) {
                // Keep the private mailbox and real name out of the public username.
                const created = await User.create({
                    username: "nova_" + randomBytes(6).toString("hex"),
                    email, emailVerifiedAt: new Date(), googleSubject: sub
                });
                // Discard an unfinished email signup for the same address.
                await SignupTicket.deleteOne({ _id: email });
                return created;
            }
            if (matches.length !== 1 || !existing.emailVerifiedAt || existing.email.toLowerCase() !== email) return null;
            if (existing.googleSubject) return existing.googleSubject === sub ? existing : null;
            return await User.findOneAndUpdate({
                _id: existing._id, email: existing.email, emailVerifiedAt: { $type: "date" },
                $or: [{ googleSubject: { $exists: false } }, { googleSubject: sub }]
            }, { $set: { googleSubject: sub } }, { returnDocument: "after" });
        } catch (error) {
            if (error.code !== 11000) throw error;
        }
    }
    return null;
}

async function finishLogin(req, res, binding, complete) {
    if (!process.env.GOOGLE_CLIENT_ID) return unavailable(res);
    if (!binding) return res.status(400).json({ message: "Reopen Google sign-in and try again." });
    try {
        if (!await allowed("google-finish/" + req.ip, 600)) {
            return res.status(429).json({ message: "Too many Google sign-in attempts. Try again later." });
        }
        const identity = await verifyIdentity(req.body?.credential, binding);
        if (!identity) return res.status(401).json({ message: "Google could not verify this sign-in. Try again." });
        if (!identity.authoritative) return res.status(403).json({ message: "Use email and password for this address." });
        const user = await resolveAccount(identity);
        if (!user) return res.status(403).json({ message: "Use your existing sign-in method for this account." });
        return await complete(req, res, {
            id: user.id, email: user.email, username: user.username,
            status: user.status, profilePicture: user.profilePicture
        }, user.authVersion);
    } catch {
        return unavailable(res);
    }
}

function finish(req, res) {
    const browser = readBrowser(req);
    return finishLogin(req, res, browser && "login/" + browser, completeWebLogin);
}

module.exports = { begin, finish, finishLogin };

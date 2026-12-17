const { randomBytes } = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/userModel");
const { completeWebLogin } = require("./webAuthController");

const client = new OAuth2Client();
const cookie = "cn_google_nonce";
const cookieOptions = () => ({
    path: "/api/auth/web/google",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict"
});

function begin(req, res) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) return res.status(503).json({ message: "Google sign-in is unavailable." });
    const nonce = randomBytes(32).toString("base64url");
    res.cookie(cookie, nonce, { ...cookieOptions(), maxAge: 10 * 60 * 1000 });
    return res.json({ clientId, nonce });
}

async function finish(req, res) {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) return res.status(503).json({ message: "Google sign-in is unavailable." });
    const nonce = (req.headers.cookie || "")
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookie + "="))
        ?.slice(cookie.length + 1);
    const { credential } = req.body || {};
    if (!nonce || typeof credential !== "string" || credential.length > 8192) {
        return res.status(400).json({ message: "Reopen Google sign-in and try again." });
    }
    let identity;
    try {
        identity = (await client.verifyIdToken({ idToken: credential, audience })).getPayload();
    } catch {
        return res.status(401).json({ message: "Google could not verify this sign-in. Please try again." });
    }
    if (!identity?.sub || !identity.email || identity.email_verified !== true || identity.nonce !== nonce) {
        return res.status(401).json({ message: "Google could not verify this sign-in. Please try again." });
    }
    // Google vouches for continuing ownership of Gmail and managed Workspace addresses.
    // Require an independent verified ChatNOVA account before its first provider binding.
    if (!identity.hd && !identity.email.toLowerCase().endsWith("@gmail.com")) {
        return res.status(403).json({ message: "Use email and password for this address." });
    }
    const user = await User.findOneAndUpdate(
        {
            email: identity.email.toLowerCase(),
            emailVerifiedAt: { $type: "date" },
            $or: [{ googleSubject: identity.sub }, { googleSubject: { $exists: false } }]
        },
        { $set: { googleSubject: identity.sub } },
        { returnDocument: "after", collation: { locale: "en", strength: 2 } }
    );
    if (!user)
        return res
            .status(403)
            .json({
                message: "Sign in with email, or create and verify an account with this Google address first."
            });
    res.clearCookie(cookie, cookieOptions());
    return completeWebLogin(
        req,
        res,
        {
            id: user.id,
            email: user.email,
            username: user.username,
            status: user.status,
            profilePicture: user.profilePicture
        },
        user.authVersion
    );
}

module.exports = { begin, finish };

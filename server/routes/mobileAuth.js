const router = require("express").Router();
const { loginWithSession } = require("../controllers/authController");
const { finishLogin } = require("../controllers/googleWebLogin");
const { issueChallenge } = require("../services/googleIdentity");
const { allowed } = require("../middleware/signupQuota");
const { createWebSession, rotateWebSession, endWebSession } = require("../services/webSessions");
const { recordNotification } = require("../services/notifications");
const protect = require("../middleware/authMiddleware");
const DeviceSession = require("../models/DeviceSession");
const { pushEnabled } = require("../services/mobilePush");

// The native client sends the refresh credential in the POST body only.
// This endpoint never reads, sets or clears the web session cookie.
router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.get("X-ChatNOVA-Android") !== "1" || (req.get("Origin") && req.get("Origin") !== "https://localhost")) {
        return res.status(403).json({ message: "Android request expected." });
    }
    next();
});

function sendSession(res, session, user) {
    res.json({ success: true, user, userId: session.userId, token: session.token,
        refreshToken: session.refresh, persistent: session.persistent,
        expiresInMs: Math.max(0, session.accessExpiresAt - Date.now()) });
}

async function complete(req, res, user, version) {
    const session = await createWebSession(user.id, "Android", req.body.rememberMe === true,
        req.app.locals.runtime.webAccessSeconds, version, true);
    void recordNotification({ io: req.app.locals.io, recipient: user.id, type: "security", label: "ChatNOVA on Android" });
    sendSession(res, session, user);
}

router.post("/login", (req, res) => loginWithSession(req, res, complete));
router.post("/google/begin", async (req, res) => {
    try {
        if (process.env.GOOGLE_CLIENT_ID) {
            if (!await allowed("google-begin/" + req.ip, 1800)) {
                return res.status(429).json({ message: "Too many attempts. Try again later." });
            }
            return res.json(await issueChallenge("android/login"));
        }
    } catch { /* Keep the password option available. */ }
    res.status(503).json({ message: "Google sign-in is unavailable." });
});
router.post("/google", (req, res) => finishLogin(req, res, "android/login", complete));

router.post("/refresh", async (req, res) => {
    try {
        const session = await rotateWebSession(req.body?.refreshToken, req.app.locals.runtime.webAccessSeconds,
            req.app.locals.disconnectSession, true);
        if (!session) return res.status(401).json({ message: "Sign in again." });
        sendSession(res, session);
    } catch {
        res.status(503).json({ message: "Session temporarily unavailable." });
    }
});

router.post("/logout", async (req, res) => {
    try {
        await endWebSession(req.body?.refreshToken, req.app.locals.disconnectSession, true);
        res.status(204).end();
    } catch {
        res.status(503).json({ message: "Could not sign out. Try again." });
    }
});

router.use("/push", protect, (req, res, next) => {
    if (!req.user.mobile) return res.status(403).json({ message: "Android sign-in required." });
    next();
});
router.put("/push", async (req, res) => {
    const token = req.body?.token;
    const callAlerts = req.body?.calls === "ring_v1";
    const activityV2 = req.body?.activityChannel === "activity_v2";
    if (typeof token !== "string" || !/^[a-zA-Z0-9_:.-]{32,4096}$/.test(token)) {
        return res.status(400).json({ message: "Invalid device token." });
    }
    if (!pushEnabled()) return res.status(503).json({ message: "Push is not configured on this server." });
    try {
        const { sessionId, userId, authVersion } = req.user;
        // An installation may switch accounts. Never send the old account's alerts to the new one.
        await DeviceSession.updateMany({ pushToken: token, _id: { $ne: sessionId } }, { $unset: { pushToken: 1, activityV2: 1, callAlerts: 1 } });
        const result = await DeviceSession.updateOne({ _id: sessionId, userId, authVersion, mobile: true,
            revokedAt: null, expiresAt: { $gt: new Date() } }, { $set: { pushToken: token, activityV2, callAlerts } });
        res.status(result.matchedCount ? 204 : 401).end();
    } catch {
        res.status(503).json({ message: "Could not enable notifications." });
    }
});
router.delete("/push", async (req, res) => {
    try {
        await DeviceSession.updateOne({ _id: req.user.sessionId, userId: req.user.userId }, { $unset: { pushToken: 1, activityV2: 1, callAlerts: 1 } });
        res.status(204).end();
    } catch {
        res.status(503).json({ message: "Could not disable notifications." });
    }
});
module.exports = router;

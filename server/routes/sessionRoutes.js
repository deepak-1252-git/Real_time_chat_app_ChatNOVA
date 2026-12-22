const express = require("express");
const mongoose = require("mongoose");
const DeviceSession = require("../models/DeviceSession");
const protect = require("../middleware/authMiddleware");

const router = express.Router();
const PAGE_SIZE = 15;
const fields = "_id platform browser createdAt";

function describe(session) {
    return { id: String(session._id), platform: session.platform, browser: session.browser || null,
        signedInAt: session.createdAt };
}

router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
}, protect, (req, res, next) => {
    if (!req.user.sessionId) {
        return res.status(403).json({ success: false, message: "Sign out and sign in again to manage your devices." });
    }
    next();
});

router.get("/", async (req, res) => {
    const { before } = req.query;
    if (before !== undefined && !mongoose.isObjectIdOrHexString(before)) {
        return res.status(400).json({ success: false, message: "Invalid device list cursor." });
    }
    const { userId, sessionId } = req.user;
    const version = req.user.authVersion;
    const active = { authVersion: version || { $in: [null, 0] }, userId, revokedAt: null, expiresAt: { $gt: new Date() } };
    const otherIds = { $ne: sessionId };
    if (before) otherIds.$lt = before;
    try {
        const [current, others] = await Promise.all([
            DeviceSession.findOne({ ...active, _id: sessionId }).select(fields).lean(),
            DeviceSession.find({ ...active, _id: otherIds }).sort({ _id: -1 }).limit(PAGE_SIZE + 1).select(fields).lean()
        ]);
        if (!current) {
            return res.set("WWW-Authenticate", "Bearer").status(401).json({ success: false, message: "Sign in again." });
        }
        const devices = others.slice(0, PAGE_SIZE).map(describe);
        const nextCursor = others.length > PAGE_SIZE ? devices[devices.length - 1].id : null;
        return res.json({ success: true, current: describe(current), devices, nextCursor });
    } catch {
        return res.status(503).json({ success: false, message: "Could not load your devices. Try again." });
    }
});

// Revoke a snapshot of all other active sessions, including later pages.
// Never trust a client-supplied ID to determine which session to preserve.
router.delete("/others", async (req, res) => {
    const { userId, sessionId } = req.user;
    try {
        const ids = await DeviceSession.distinct("_id", {
            userId, _id: { $ne: sessionId }, revokedAt: null, expiresAt: { $gt: new Date() }
        });
        if (ids.length) {
            await DeviceSession.updateMany({ userId, _id: { $in: ids }, revokedAt: null },
                { $set: { revokedAt: new Date() }, $unset: { pushToken: 1 } });
            for (const id of ids) req.app.locals.disconnectSession(String(id), true);
        }
        res.sendStatus(204);
    } catch {
        res.status(503).json({ message: "Could not confirm sign-out. Try again." });
    }
});

router.delete("/:id", async (req, res) => {
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) {
        return res.status(400).json({ success: false, message: "Invalid device session." });
    }
    if (id.toLowerCase() === req.user.sessionId.toLowerCase()) {
        return res.status(409).json({ success: false, message: "Use Sign out in the account menu for this session." });
    }
    try {
        const owned = { _id: id, userId: req.user.userId };
        const changed = await DeviceSession.updateOne({ ...owned, revokedAt: null }, { $set: { revokedAt: new Date() }, $unset: { pushToken: 1 } });
        // A retry after a committed write can safely repeat the live disconnect for the same owner.
        if (changed.matchedCount || await DeviceSession.exists(owned)) req.app.locals.disconnectSession(id.toLowerCase(), true);
        return res.status(204).end();
    } catch {
        return res.status(503).json({ success: false, message: "Could not confirm sign-out. Try again." });
    }
});

module.exports = router;

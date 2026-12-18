const express = require("express");
const { timingSafeEqual } = require("node:crypto");
const protect = require("../middleware/authMiddleware");
const media = require("../services/mediaAssets");
const { cleanup } = require("../services/mediaCleanup");
const router = express.Router();
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });

router.post("/sign", protect, async (req, res) => {
    res.json(await media.reserve(String(req.user.userId), req.body));
});

router.post("/cleanup", async (req, res) => {
    const secret = process.env.MEDIA_CRON_SECRET;
    const supplied = Buffer.from(req.get("Authorization") || "");
    const expected = Buffer.from("Bearer " + secret);
    if (!secret || secret.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return res.sendStatus(403);
    }
    res.json(await cleanup());
});
router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (!media.handle(err, res)) res.status(503).json({ message: "Media service unavailable. Please retry." });
});
module.exports = router;

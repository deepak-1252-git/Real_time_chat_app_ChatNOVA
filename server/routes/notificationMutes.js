const express = require("express");
const protect = require("../middleware/authMiddleware");
const User = require("../models/userModel");
const Connection = require("../models/Connection");
const Mute = require("../models/NotificationMute");
const { isId } = require("../services/postAccess");

const router = express.Router();
router.use(protect, (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
router.param("peer", async (req, res, next, peer) => {
    const recipient = req.user.userId;
    if (!isId(peer) || peer.toLowerCase() === String(recipient)) return res.status(400).json({ message: "Choose another account." });
    const [exists, blocked] = await Promise.all([User.exists({ _id: peer }),
        Connection.exists({ pairKey: Connection.makePairKey(recipient, peer), status: "blocked" })]);
    if (!exists || blocked) return res.status(404).json({ message: "Account unavailable." });
    req.mutePair = { recipient, actor: peer };
    next();
});
router.get("/:peer", async (req, res) => res.json({ muted: Boolean(await Mute.exists(req.mutePair)) }));
router.put("/:peer", async (req, res) => {
    try { await Mute.updateOne(req.mutePair, { $setOnInsert: req.mutePair }, { upsert: true }); }
    catch (err) { if (err.code !== 11000) throw err; }
    const { actor, recipient } = req.mutePair;
    if (await User.countDocuments({ _id: { $in: [actor, recipient] } }) !== 2) {
        await Mute.deleteOne(req.mutePair);
        return res.status(404).json({ message: "Account unavailable." });
    }
    res.json({ muted: true });
});
router.delete("/:peer", async (req, res) => {
    await Mute.deleteOne(req.mutePair);
    res.json({ muted: false });
});
module.exports = router;

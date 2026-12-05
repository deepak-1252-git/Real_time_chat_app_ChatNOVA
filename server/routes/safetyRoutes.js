const express = require("express");
const mongoose = require("mongoose");
const protect = require("../middleware/authMiddleware");
const User = require("../models/userModel");
const Connection = require("../models/Connection");
const UserReport = require("../models/UserReport");

const router = express.Router();
const validId = id => typeof id === "string" && /^[a-f\d]{24}$/i.test(id);
router.use(protect, (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

router.param("peer", async (req, res, next, value) => {
    if (!validId(value) || value.toLowerCase() === String(req.user.userId)) {
        return res.status(400).json({ message: "Choose another account." });
    }
    req.peer = value.toLowerCase();
    if (!await User.exists({ _id: req.peer })) return res.status(404).json({ message: "Account unavailable." });
    next();
});

router.get("/blocks", async (req, res) => {
    const owner = String(req.user.userId);
    const filter = { status: "blocked", blockedBy: owner };
    if (req.query.after !== undefined) {
        if (!validId(req.query.after)) return res.status(400).json({ message: "Invalid page." });
        filter._id = { $gt: req.query.after };
    }
    const rows = await Connection.find(filter).sort({ _id: 1 }).limit(31).select("requester recipient").lean();
    const page = rows.slice(0, 30);
    const ids = page.map(row => String(row.requester) === owner ? row.recipient : row.requester);
    const users = await User.find({ _id: { $in: ids } }).select("username").lean();
    const names = new Map(users.map(user => [String(user._id), user.username]));
    res.json({ users: ids.filter(id => names.has(String(id))).map(id => ({ userId: id, username: names.get(String(id)) })),
        next: rows.length > 30 ? page.at(-1)._id : null });
});

router.put("/blocks/:peer", async (req, res) => {
    const owner = String(req.user.userId), peer = req.peer;
    const pairKey = Connection.makePairKey(owner, peer);
    const update = {
        $setOnInsert: { requester: owner, recipient: peer },
        $set: { status: "blocked" }, $addToSet: { blockedBy: owner }
    };
    let previous;
    try {
        previous = await Connection.findOneAndUpdate({ pairKey }, update, { upsert: true, returnDocument: "before" });
    } catch (error) {
        if (error.code !== 11000) throw error;
        previous = await Connection.findOneAndUpdate({ pairKey }, update, { upsert: true, returnDocument: "before" });
    }
    if (previous) await require("../models/PrivateGroup").forgetConnection(previous._id);
    const io = req.app.locals.io;
    io?.to("user:" + owner).emit("safetyChanged");
    if (!previous) io?.to("user:" + peer).emit("directoryChanged");
    if (previous && previous.status !== "blocked") {
        req.app.locals.revokeCall(owner, peer);
        for (const [userId, other] of [[owner, peer], [peer, owner]]) {
            io?.to("user:" + userId).emit("connectionRemoved", {
                connectionId: String(previous._id), reason: "removed", userId: other
            });
        }
        await req.app.locals.refreshOnlineUsers?.();
    }
    res.sendStatus(204);
});

router.delete("/blocks/:peer", async (req, res) => {
    const owner = req.user.userId;
    const pairKey = Connection.makePairKey(owner, req.peer);
    // Compare-and-swap also protects a peer's independent block during simultaneous unblocks.
    for (;;) {
        const row = await Connection.findOne({ pairKey, status: "blocked", blockedBy: owner }).select("blockedBy").lean();
        if (!row) break;
        const filter = { _id: row._id, blockedBy: row.blockedBy, status: "blocked" };
        const result = row.blockedBy.length === 1 ? await Connection.deleteOne(filter) :
            await Connection.updateOne(filter, { $pull: { blockedBy: new mongoose.Types.ObjectId(owner) } });
        if (result.deletedCount) req.app.locals.io?.to("user:" + req.peer).emit("directoryChanged");
        if (result.deletedCount || result.modifiedCount) break;
    }
    req.app.locals.io?.to("user:" + owner).emit("safetyChanged");
    res.sendStatus(204);
});

router.post("/messages/:messageId/reports", require("./messageReport"));

router.post("/reports/:peer", async (req, res) => {
    const { reason, details = "" } = req.body || {};
    if (!["spam", "harassment", "impersonation", "other"].includes(reason) || typeof details !== "string" || details.length > 500) {
        return res.status(400).json({ message: "Select a reason and use up to 500 characters." });
    }
    const day = new Date().toISOString().slice(0, 10);
    const key = { reporter: req.user.userId, target: req.peer, day };
    // Unique MongoDB slots enforce the per-account limit even with multiple API workers.
    for (let slot = 0; slot < 5; slot++) {
        try {
            const report = await UserReport.create({ ...key, slot, reason, details: details.trim() });
            return res.status(201).json({ receipt: report.id });
        } catch (error) {
            if (error.code !== 11000) throw error;
            const existing = await UserReport.findOne(key).select("_id").lean();
            if (existing) return res.json({ receipt: existing._id });
        }
    }
    res.status(429).json({ message: "Daily report limit reached. Try again tomorrow (UTC)." });
});

router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not complete that action. Please try again." });
});
module.exports = router;

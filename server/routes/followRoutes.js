const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const Follow = require("../models/Follow");
const Connection = require("../models/Connection");
const User = require("../models/userModel");

const router = express.Router();
const validId = value => typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);
const unavailable = res => res.status(404).json({ message: "Follow request or account unavailable." });
const intervalMs = 10 * 60 * 1000;
const views = new Map([
    ["requests", ["target", "pending", "follower"]], ["sent", ["follower", "pending", "target"]],
    ["followers", ["target", "approved", "follower"]], ["following", ["follower", "approved", "target"]]
]);

function changed(req, follower, target) {
    req.app.locals.io?.to("user:" + follower).to("user:" + target).emit("followsChanged");
}
async function available(follower, target, pairKey) {
    const [numUsers, blocked] = await Promise.all([
        User.countDocuments({ _id: { $in: [follower, target] } }), Connection.exists({ pairKey, status: "blocked" })
    ]);
    return numUsers === 2 && !blocked;
}
async function reserveAttempt(id, bucket) {
    // All API workers consume the same budget. An older in-flight request cannot reset a newer bucket.
    await User.updateOne({ _id: id, $or: [{ "followBudget.bucket": { $exists: false } }, { "followBudget.bucket": { $lt: bucket } }] },
        { $set: { followBudget: { bucket, count: 0 } } }, { timestamps: false });
    const result = await User.updateOne({ _id: id, "followBudget.bucket": bucket, "followBudget.count": { $lt: 10 } },
        { $inc: { "followBudget.count": 1 } }, { timestamps: false });
    return result.modifiedCount === 1;
}
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); }, protect);

router.get("/", async (req, res) => {
    const view = views.get(req.query.view), before = req.query.before;
    if (!view || (before !== undefined && !validId(before))) return res.status(400).json({ message: "Invalid follow list or page." });
    const [owner, status, peer] = view;
    const match = { [owner]: new Types.ObjectId(req.user.userId), status };
    if (before) match._id = { $lt: new Types.ObjectId(before) };
    const pageSize = 20;
    const rows = await Follow.aggregate([
        { $match: match }, { $sort: { _id: -1 } },
        { $lookup: { from: Connection.collection.name, localField: "pairKey", foreignField: "pairKey",
            pipeline: [{ $match: { status: "blocked" } }, { $project: { _id: 1 } }], as: "block" } },
        { $match: { "block.0": { $exists: false } } },
        { $lookup: { from: User.collection.name, localField: peer, foreignField: "_id",
            pipeline: [{ $project: { username: 1, profilePicture: 1 } }], as: "person" } }, { $unwind: "$person" },
        { $limit: pageSize + 1 },
        { $project: { _id: 0, id: "$_id", username: "$person.username", userId: "$person._id",
            profilePicture: { $ifNull: ["$person.profilePicture", ""] }, status: 1 } }
    ]);
    const items = rows.slice(0, pageSize);
    res.json({ items, next: rows.length > pageSize ? items.at(-1).id : null });
});

router.put("/to/:peer", async (req, res) => {
    const follower = String(req.user.userId), target = req.params.peer.toLowerCase();
    if (!validId(target) || target === follower) return res.status(400).json({ message: "Choose another account." });
    const pairKey = Connection.makePairKey(follower, target);
    if (!await available(follower, target, pairKey)) return unavailable(res);
    const read = () => Follow.findOne({ follower, target }).select("_id status").lean();
    let row = await read(), created = false;
    if (!row) {
        const now = Date.now(), bucket = Math.floor(now / intervalMs);
        if (!await reserveAttempt(follower, bucket)) {
            row = await read();
            if (!row) {
                const seconds = Math.ceil(((bucket + 1) * intervalMs - now) / 1000);
                return res.set("Retry-After", String(seconds)).status(429).json({ message: "Follow request limit reached. Try again later." });
            }
        } else {
            try {
                row = await Follow.create({ follower, target, pairKey });
                created = true;
            } catch (error) {
                if (error.code !== 11000) throw error;
                row = await read();
                if (!row) return res.status(409).json({ message: "Follow state changed. Refresh and try again." });
            }
        }
    }
    // A block or account deletion can overlap insertion or a retry.
    if (!await available(follower, target, pairKey)) {
        await Follow.deleteOne({ _id: row._id });
        return unavailable(res);
    }
    if (created) changed(req, follower, target);
    res.status(created ? 201 : 200).json({ id: row._id, status: row.status });
});

router.put("/:id/approve", async (req, res) => {
    if (!validId(req.params.id)) return unavailable(res);
    const target = req.user.userId;
    const edge = await Follow.findOne({ _id: req.params.id, target }).select("follower pairKey").lean();
    if (!edge || !await available(edge.follower, target, edge.pairKey)) return unavailable(res);
    const result = await Follow.updateOne({ _id: edge._id, target }, { $set: { status: "approved" } });
    if (!result.matchedCount || !await available(edge.follower, target, edge.pairKey)) return unavailable(res);
    if (result.modifiedCount) changed(req, edge.follower, target);
    res.sendStatus(204);
});

router.delete("/:id", async (req, res) => {
    const status = req.query.status, actor = req.user.userId;
    if (!validId(req.params.id) || !["pending", "approved"].includes(status)) return res.status(400).json({ message: "Invalid follow action." });
    const filter = { _id: req.params.id, $or: [{ follower: actor }, { target: actor }] };
    const row = await Follow.findOneAndDelete({ ...filter, status }).select("follower target").lean();
    if (row) changed(req, row.follower, row.target);
    else if (await Follow.exists(filter)) return res.status(409).json({ message: "Follow state changed. Check the current list." });
    res.sendStatus(204);
});
router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not update follow information. Try again." });
});
module.exports = router;

const assets = require("../services/mediaAssets");
const express = require("express");
const { randomUUID } = require("node:crypto");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const Story = require("../models/Story");
const User = require("../models/userModel");
const { visibleTo, isId, CONNECTED, acceptedPeers } = require("../services/postAccess");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");
const { submitMessageReport } = require("../services/messageReport");
const publishPhoto = require("../services/publishPhoto");

const router = express.Router();
const fields = "author alt caption createdAt expiresAt audience";
const unavailable = res => res.status(404).json({ message: "Story unavailable." });
const pageSize = 12;

router.use((_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    next();
}, protect);

async function activeStory(viewer, id, select) {
    if (!isId(id)) return null;
    const row = await Story.findOne({ _id: id, deleted: false, expiresAt: { $gt: new Date() } }).select("author").lean();
    if (!row) return null;
    const filter = await visibleTo(viewer, row.author, CONNECTED);
    if (!filter) return null;
    return Story.findOne({ ...filter, _id: id, expiresAt: { $gt: new Date() } }).select(select);
}

router.get("/", async (req, res) => {
    const viewer = new Types.ObjectId(req.user.userId);
    const cursor = decodeCursor(req.query.before, viewer, "stories");
    if (req.query.before !== undefined && !cursor) return res.status(400).json({ message: "Invalid stories page." });
    const allowed = await acceptedPeers(viewer);
    const filter = { deleted: false, expiresAt: { $gt: new Date() },
        $or: [{ author: viewer }, { author: { $in: allowed }, audience: CONNECTED }] };
    if (cursor) filter.$and = [{ $or: [{ createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } }] }];
    const rows = await Story.aggregate([
        { $match: filter }, { $sort: { createdAt: -1, _id: -1 } },
        { $project: { author: 1, alt: 1, caption: 1, audience: 1, createdAt: 1, expiresAt: 1 } },
        { $lookup: { from: User.collection.name, localField: "author", foreignField: "_id",
            pipeline: [{ $project: { username: 1 } }], as: "person" } }, { $unwind: "$person" },
        { $set: { username: "$person.username", mine: { $eq: ["$author", viewer] } } },
        { $unset: "person" }, { $limit: pageSize + 1 }
    ]);
    const serverTime = Date.now();
    const items = rows.slice(0, pageSize).filter(row => +row.expiresAt > serverTime);
    res.json({ items, serverTime, next: rows.length > pageSize ? encodeCursor(rows[pageSize - 1], viewer, "stories") : null });
});

router.post("/publish-key", (_req, res) => res.json({ key: Date.now() + "." + randomUUID() }));
router.post("/:requestId", publishPhoto(Story, { story: true }));

router.get("/:id", async (req, res) => {
    const row = await activeStory(req.user.userId, req.params.id, fields);
    if (!row) return unavailable(res);
    const author = await User.findById(row.author).select("username").lean();
    const serverTime = Date.now();
    if (!author || +row.expiresAt <= serverTime) return unavailable(res);
    res.json({ item: { ...row.toObject(), username: author.username, mine: String(row.author) === req.user.userId }, serverTime });
});
router.get("/:id/photo", async (req, res) => {
    const row = await activeStory(req.user.userId, req.params.id, "author photo mediaAsset expiresAt");
    const photo = await assets.read(row, "story");
    if (!photo || !await activeStory(req.user.userId, req.params.id, "_id")) return unavailable(res);
    res.type("image/jpeg").end(photo);
});
router.post("/:id/reports", (req, res) => submitMessageReport(req, res, async () => {
    const row = await activeStory(req.user.userId, req.params.id, fields + " photo mediaAsset");
    const photo = await assets.read(row, "story");
    if (!photo || !await activeStory(req.user.userId, req.params.id, "_id")) return null;
    return { _id: row._id, sender: row.author, createdAt: row.createdAt, text: row.caption || "", alt: row.alt, photo };
}, "story"));
router.delete("/:id", async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    const result = await Story.findOneAndUpdate({ _id: req.params.id, author: req.user.userId, expiresAt: { $gt: new Date() } },
        { $set: { deleted: true }, $unset: { photo: 1, alt: 1, caption: 1, digest: 1, audience: 1 } },
        { returnDocument: "before" }).select("author audience deleted").lean();
    if (!result) return unavailable(res);
    await assets.enqueue({ kind: "story", refId: result._id });
    if (!result.deleted) require("../services/contentChanged").changed(req, result, "story", true);
    return res.sendStatus(204);
});
router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (assets.handle(err, res)) return;
    res.status(500).json({ message: "Could not complete the story request. Try again." });
});
module.exports = router;

const assets = require("../services/mediaAssets");
const express = require("express");
const { randomUUID } = require("node:crypto");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const Story = require("../models/Story");
const { recordNotification, removeNotification } = require("../services/notifications");
const StoryView = require("../models/StoryView");
const User = require("../models/userModel");
const { visibleTo, isId, CONNECTED, acceptedPeers } = require("../services/postAccess");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");
const { submitMessageReport } = require("../services/messageReport");
const publishPhoto = require("../services/publishPhoto");

const router = express.Router();
const fields = "author alt caption captionEmbedded createdAt expiresAt audience";
const unavailable = res => res.status(404).json({ message: "Story unavailable." });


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
    const pageSize = req.query.strip === "1" ? 60 : 12;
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
            pipeline: [{ $project: { username: 1, profilePicture: 1 } }], as: "person" } }, { $unwind: "$person" },
        { $set: { username: "$person.username", profilePicture: "$person.profilePicture", mine: { $eq: ["$author", viewer] } } },
        { $unset: "person" }, { $limit: pageSize + 1 }
    ]);
    const serverTime = Date.now();
    const items = rows.slice(0, pageSize).filter(row => +row.expiresAt > serverTime);
    if (req.query.strip === "1") {
        const seen = new Set((await StoryView.distinct("story", { viewer,
            story: { $in: items.map(item => item._id) } })).map(String));
        for (const item of items) item.seen = seen.has(String(item._id));
    }
    res.json({ items, serverTime, next: rows.length > pageSize ? encodeCursor(rows[pageSize - 1], viewer, "stories") : null });
});

router.post("/publish-key", (_req, res) => res.json({ key: Date.now() + "." + randomUUID() }));
router.post("/:requestId", publishPhoto(Story, { story: true }));

router.get("/:id", async (req, res) => {
    const row = await activeStory(req.user.userId, req.params.id, fields);
    if (!row) return unavailable(res);
    const author = await User.findById(row.author).select("username profilePicture").lean();
    const serverTime = Date.now();
    if (!author || +row.expiresAt <= serverTime) return unavailable(res);
    res.json({ item: { ...row.toObject(), username: author.username, profilePicture: author.profilePicture, mine: String(row.author) === req.user.userId }, serverTime });
});
// A decoded slide records one view per account. Replaying the view request
// cannot erase an existing reaction. Owners never count as their own viewers.
router.put("/:id/view", async (req, res) => {
    const viewer = req.user.userId;
    const row = await activeStory(viewer, req.params.id, "author expiresAt");
    if (!row || String(row.author) === viewer) return unavailable(res);
    const reaction = req.body?.reaction;
    const key = { story: row._id, viewer };
    const update = { $setOnInsert: { viewedAt: new Date(), expiresAt: row.expiresAt } };
    if (reaction === null) update.$unset = { reaction: 1 };
    else if (reaction !== undefined) {
        if (!StoryView.schema.path("reaction").enumValues.includes(reaction)) {
            return res.status(400).json({ message: "Choose a story reaction." });
        }
        update.$set = { reaction };
    }
    const record = await StoryView.findOneAndUpdate(key, update,
        { upsert: true, returnDocument: "after", runValidators: true }).lean();
    if (!await activeStory(viewer, req.params.id, "author")) {
        await StoryView.deleteOne(key);
        return unavailable(res);
    }
    if (reaction !== undefined) {
        const notice = { io: req.app.locals.io, recipient: row.author, actor: viewer,
            type: "story_reaction", target: String(row._id) };
        if (reaction === null) await removeNotification(notice);
        else await recordNotification(notice);
    }
    res.json({ reaction: record.reaction || null });
});

router.get("/:id/viewers", async (req, res) => {
    const owner = req.user.userId;
    const row = await activeStory(owner, req.params.id, "author");
    if (!row || String(row.author) !== owner) return unavailable(res);
    const viewers = await StoryView.aggregate([
        { $match: { story: row._id, viewer: { $in: await acceptedPeers(new Types.ObjectId(owner)) },
            expiresAt: { $gt: new Date() } } },
        { $sort: { viewedAt: -1 } },
        { $lookup: { from: User.collection.name, localField: "viewer", foreignField: "_id",
            pipeline: [{ $project: { username: 1, profilePicture: 1 } }], as: "person" } },
        { $unwind: "$person" },
        { $project: { _id: 0, username: "$person.username", profilePicture: "$person.profilePicture",
            reaction: 1, viewedAt: 1 } }
    ]);
    if (!await activeStory(owner, req.params.id, "author")) return unavailable(res);
    res.json({ viewers });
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
    await StoryView.deleteMany({ story: result._id });
    await removeNotification({ io: req.app.locals.io, recipient: req.user.userId,
        type: "story_reaction", target: String(result._id) });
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

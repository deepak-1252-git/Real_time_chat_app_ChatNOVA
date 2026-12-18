const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const { PUBLIC } = require("../services/postAccess");
const Connection = require("../models/Connection");
const PostSave = require("../models/PostSave");
const PostLike = require("../models/PostLike");
const Post = require("../models/Post");
const User = require("../models/userModel");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router();
const pageSize = 6;
const anchorScope = "community-feed/head";
const pageScope = "community-feed/page";

function timeBoundary(cursor, direction, inclusive = false) {
    if (!cursor) return {};
    const idComparison = inclusive ? "$lte" : direction;
    return { $or: [
        { createdAt: { [direction]: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { [idComparison]: new Types.ObjectId(cursor.id) } }
    ] };
}

function visiblePosts(blocked, boundary, probe = false) {
    return Post.aggregate([
        { $match: { deleted: false, audience: PUBLIC, author: { $nin: blocked }, ...boundary } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $project: probe ? { author: 1 } : { author: 1, caption: 1, alt: 1, audience: 1, createdAt: 1 } },
        { $lookup: {
            from: User.collection.name, localField: "author", foreignField: "_id",
            pipeline: [{ $project: { username: 1 } }], as: "person"
        } },
        { $unwind: "$person" }, { $limit: probe ? 1 : pageSize + 1 },
        { $set: { username: "$person.username" } }, { $unset: "person" }
    ]);
}

router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); }, protect);

router.get("/", async (req, res) => {
    const viewer = new Types.ObjectId(req.user.userId);
    const anchor = decodeCursor(req.query.anchor, viewer, anchorScope);
    const before = decodeCursor(req.query.before, viewer, pageScope);
    if ((req.query.anchor !== undefined && !anchor) || (req.query.before !== undefined && (!before || !anchor))) {
        return res.status(400).json({ message: "Invalid feed page. Reopen the feed." });
    }
    // Enforce both bounds when navigating with cursors from different visits.
    const filters = [];
    if (anchor) filters.push(timeBoundary(anchor, "$lt", true));
    if (before) filters.push(timeBoundary(before, "$lt"));
    require("../services/contentChanged").watch(req, "feed");
    const blocked = await Connection.peersWithStatus(viewer, "blocked");
    const [rows, newer] = await Promise.all([
        visiblePosts(blocked, filters.length ? { $and: filters } : {}),
        anchor ? visiblePosts(blocked, timeBoundary(anchor, "$gt"), true) : []
    ]);
    const items = rows.slice(0, pageSize);
    let page = req.query.include === "likes" ? await PostLike.summaries(items, viewer) : items;
    if (req.query.saved === "me") page = await PostSave.withSaved(page, viewer);
    res.json({
        items: page, anchor: req.query.anchor ?? (items.length ? encodeCursor(items[0], viewer, anchorScope) : null),
        next: rows.length > pageSize ? encodeCursor(items.at(-1), viewer, pageScope) : null,
        hasNew: newer.length > 0
    });
});

router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not load the feed. Try again." });
});
module.exports = router;

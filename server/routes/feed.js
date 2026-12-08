const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const Follow = require("../models/Follow");
const Connection = require("../models/Connection");
const PostSave = require("../models/PostSave");
const PostLike = require("../models/PostLike");
const Post = require("../models/Post");
const User = require("../models/userModel");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router();
const pageSize = 6;
const anchorScope = "following-feed/head";
const pageScope = "following-feed/page";

function timeBoundary(cursor, direction, inclusive = false) {
    if (!cursor) return {};
    const idComparison = inclusive ? "$lte" : direction;
    return { $or: [
        { createdAt: { [direction]: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { [idComparison]: new Types.ObjectId(cursor.id) } }
    ] };
}

function visiblePosts(viewer, boundary, probe = false) {
    // Read at most one page per approved author using the existing author/time index.
    // A persisted block still takes precedence during follow cleanup.
    const limit = probe ? 1 : pageSize + 1;
    const pipeline = [
        { $match: { follower: viewer, status: "approved", target: { $ne: viewer } } },
        { $lookup: {
            from: Connection.collection.name, localField: "pairKey", foreignField: "pairKey",
            pipeline: [{ $match: { status: "blocked" } }, { $project: { _id: 1 } }], as: "block"
        } },
        { $match: { "block.0": { $exists: false } } },
        { $lookup: {
            from: User.collection.name, localField: "target", foreignField: "_id",
            pipeline: [{ $project: { username: 1 } }], as: "person"
        } },
        { $unwind: "$person" },
        { $lookup: {
            from: Post.collection.name, localField: "target", foreignField: "author",
            pipeline: [
                { $match: { audience: "followers", deleted: false, ...boundary } },
                { $sort: { createdAt: -1, _id: -1 } }, { $limit: limit },
                { $project: probe ? { _id: 1 } : { author: 1, caption: 1, alt: 1, audience: 1, createdAt: 1 } }
            ], as: "post"
        } },
        { $unwind: "$post" }
    ];
    if (probe) return Follow.aggregate([...pipeline, { $limit: 1 }, { $project: { _id: 1 } }]);
    return Follow.aggregate([...pipeline,
        { $replaceWith: { $mergeObjects: ["$post", { username: "$person.username" }] } },
        { $sort: { createdAt: -1, _id: -1 } }, { $limit: limit }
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
    const [rows, newer] = await Promise.all([
        visiblePosts(viewer, filters.length ? { $and: filters } : {}),
        anchor ? visiblePosts(viewer, timeBoundary(anchor, "$gt"), true) : []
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
    res.status(500).json({ message: "Could not load the following feed. Try again." });
});
module.exports = router;

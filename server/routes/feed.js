const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const { PUBLIC } = require("../services/postAccess");
const Connection = require("../models/Connection");
const PostSave = require("../models/PostSave");
const PostLike = require("../models/PostLike");
const Post = require("../models/Post");
const User = require("../models/userModel");
const { feedCursors, shuffle, pageSize, windowSize } = require("../services/feedOrder");

const router = express.Router();

function timeBoundary(cursor, direction, inclusive = false) {
    if (!cursor) return {};
    const idComparison = inclusive ? "$lte" : direction;
    return { $or: [
        { createdAt: { [direction]: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { [idComparison]: new Types.ObjectId(cursor.id) } }
    ] };
}

// Every read, including pending IDs and the new-post probe, applies current
// visibility and excludes accounts that no longer exist.
function visiblePosts(blocked, filter, limit, byId = false, byline = false) {
    return Post.aggregate([
        { $match: { deleted: false, audience: PUBLIC, author: { $nin: blocked }, ...filter } },
        ...(!byId ? [{ $sort: { createdAt: -1, _id: -1 } }] : []),
        { $project: limit === 1 && !byId ? { author: 1 } : { author: 1, caption: 1, alt: 1, audience: 1, createdAt: 1 } },
        { $lookup: {
            from: User.collection.name, localField: "author", foreignField: "_id",
            pipeline: [{ $project: { username: 1, ...(byline && { profilePicture: 1 }) } }], as: "person"
        } },
        { $unwind: "$person" }, { $limit: limit },
        { $set: { username: "$person.username", ...(byline && { profilePicture: "$person.profilePicture" }) } }, { $unset: "person" }
    ]);
}

async function readPage(blocked, cursors, anchor, { upper, lower, remaining }, byline, size) {
    const rows = [];
    let oldest = lower && { createdAt: lower.createdAt, _id: lower.id };
    if (remaining?.length) {
        const ids = remaining.map(id => new Types.ObjectId(id));
        const pending = await visiblePosts(blocked, { _id: { $in: ids } }, ids.length, true, byline);
        const byId = new Map(pending.map(row => [String(row._id), row]));
        for (const id of remaining) if (byId.has(id)) rows.push(byId.get(id));
    }
    let hasOlder = false;
    if (rows.length <= size) {
        const boundary = lower ? timeBoundary(lower, "$lt") : timeBoundary(upper, "$lt", true);
        if (rows.length === size) {
            hasOlder = (await visiblePosts(blocked, boundary, 1)).length > 0;
        } else {
            const batch = await visiblePosts(blocked, boundary, windowSize + 1, false, byline);
            hasOlder = batch.length > windowSize;
            if (hasOlder) batch.pop();
            if (batch.length) {
                anchor ??= cursors.head(batch[0]);
                oldest = batch.at(-1);
                rows.push(...shuffle(batch, cursors.seed));
            }
        }
    }
    const items = rows.slice(0, size);
    const next = hasOlder || rows.length > size ?
        cursors.next(anchor, oldest, rows.slice(size)) : null;
    return { items, next, anchor: anchor ?? null };
}

router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); }, protect);

router.get("/", async (req, res) => {
    const viewer = new Types.ObjectId(req.user.userId);
    const cursors = feedCursors(req.user);
    const cursor = cursors.parse(req.query.anchor, req.query.before);
    if (!cursor) return res.status(400).json({ message: "Invalid feed page. Reopen the feed." });

    require("../services/contentChanged").watch(req, "feed");
    const blocked = await Connection.peersWithStatus(viewer, "blocked");
    const [page, newer] = await Promise.all([
        readPage(blocked, cursors, req.query.anchor, cursor, req.query.byline === "1", req.query.limit === "20" ? 20 : pageSize),
        cursor.upper ? visiblePosts(blocked, timeBoundary(cursor.upper, "$gt"), 1) : []
    ]);
    const [likes, saves, counts] = await Promise.all([
        req.query.include === "likes" && PostLike.summaries(page.items, viewer),
        req.query.saved === "me" && PostSave.withSaved(page.items, viewer),
        req.query.counts === "1" && require("../services/postCounts")(page.items, viewer, blocked)
    ]);
    page.items = page.items.map((post, i) => ({ ...post,
        ...(likes && { reaction: likes[i].reaction }), ...(saves && { saved: saves[i].saved }),
        ...(counts && { commentCount: counts.get(String(post._id)) || 0 }) }));
    res.json({ ...page, hasNew: newer.length > 0 });
});

router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not load the feed. Try again." });
});
module.exports = router;

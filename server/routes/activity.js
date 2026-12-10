const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const Follow = require("../models/Follow");
const Connection = require("../models/Connection");
const Mute = require("../models/NotificationMute");
const Comment = require("../models/PostComment");
const Post = require("../models/Post");
const User = require("../models/userModel");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");
const { isId } = require("../services/postAccess");

const router = express.Router();
const pageSize = 12;
const detailSize = 5;
const month = 30 * 86400000;
const unavailable = res => res.status(404).json({ message: "Activity unavailable." });
const byTime = { createdAt: -1, _id: -1 };
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); }, protect);

function person(field) {
    return [
        { $lookup: { from: User.collection.name, localField: field, foreignField: "_id",
            pipeline: [{ $project: { username: 1 } }], as: "person" } }, { $unwind: "$person" }
    ];
}

function incoming(owner, hidden, peer, until) {
    const actor = peer || { $nin: hidden };
    return [
        { $match: { target: owner, follower: actor, status: "pending" } },
        { $project: { actor: "$follower", kind: { $literal: "follow" }, createdAt: { $ifNull: ["$createdAt", { $toDate: "$_id" }] } } },
        { $unionWith: { coll: Connection.collection.name, pipeline: [
            { $match: { recipient: owner, requester: actor, status: "pending" } },
            { $project: { actor: "$requester", kind: { $literal: "connection" }, createdAt: { $ifNull: ["$createdAt", { $toDate: "$_id" }] } } }
        ] } },
        { $match: { createdAt: { $lte: until } } },
        { $group: { _id: "$actor", createdAt: { $max: "$createdAt" }, requests: { $push: { kind: "$kind", id: "$_id" } } } },
        ...person("_id"),
        { $project: { createdAt: 1, username: "$person.username", requests: 1 } }
    ];
}

// A mention identifies its original recipient. Each read checks the post audience
// and all three relationships again, including blocks between the author and commenter.
function visibleMentionSources(viewer, hidden) {
    const sender = { $toString: "$sender" }, author = { $toString: "$postOwner" };
    return [
        { $match: { postOwner: { $nin: hidden.filter(id => !id.equals(viewer)) } } },
        { $lookup: { from: Post.collection.name, localField: "post", foreignField: "_id",
            let: { owner: "$postOwner" }, pipeline: [
                { $match: { deleted: false, $expr: { $eq: ["$author", "$$owner"] } } },
                { $project: { audience: 1 } }
            ], as: "source" } }, { $unwind: "$source" },
        { $lookup: { from: User.collection.name, localField: "postOwner", foreignField: "_id",
            pipeline: [{ $project: { _id: 1 } }], as: "author" } },
        { $match: { "author.0": { $exists: true } } },
        { $lookup: { from: Follow.collection.name, localField: "postOwner", foreignField: "target",
            pipeline: [{ $match: { follower: viewer, status: "approved" } }, { $project: { _id: 1 } }], as: "follows" } },
        { $match: { $or: [{ postOwner: viewer }, { "source.audience": "followers", "follows.0": { $exists: true } }] } },
        { $set: { pair: { $cond: [{ $lt: [sender, author] }, { $concat: [sender, "_", author] },
            { $concat: [author, "_", sender] }] } } },
        { $lookup: { from: Connection.collection.name, localField: "pair", foreignField: "pairKey",
            pipeline: [{ $match: { status: "blocked" } }, { $project: { _id: 1 } }], as: "sourceBlock" } },
        { $match: { "sourceBlock.0": { $exists: false } } }
    ];
}

function commentActivity(owner, hidden, postId, until, mentions, detailCursor) {
    const match = { [mentions ? "mentionRecipients" : "postOwner"]: owner, deleted: false, sender: { $nin: hidden },
        createdAt: { $gt: new Date(Date.now() - month), $lte: until } };
    if (postId) match.post = postId;
    if (detailCursor) Object.assign(match, olderThan(detailCursor));
    const source = [{ $match: match }];
    if (mentions) source.push(...visibleMentionSources(owner, hidden));
    source.push(...person("sender"));
    // Lists contain counts and dates. Only an explicit detail read selects comment text.
    if (!postId) source.push({ $group: { _id: "$post", count: { $sum: 1 }, createdAt: { $max: "$createdAt" } } });
    else source.push({ $sort: byTime }, { $limit: mentions ? detailSize + 1 : detailSize });
    if (!mentions) source.push(
        { $lookup: { from: Post.collection.name, localField: postId ? "post" : "_id", foreignField: "_id",
            pipeline: [{ $match: { author: owner, deleted: false } }, { $project: { _id: 1 } }], as: "source" } },
        { $unwind: "$source" }
    );
    source.push({ $project: postId ? { text: 1, createdAt: 1, username: "$person.username" } : { count: 1, createdAt: 1 } });
    return source;
}

function olderThan(cursor) {
    return { $or: [{ createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } }] };
}

router.get(["/:view", "/:view/:id"], async (req, res) => {
    const { view, id } = req.params;
    if (!["requests", "comments", "mentions"].includes(view) || (id && !isId(id))) return unavailable(res);
    const owner = new Types.ObjectId(req.user.userId);
    const selected = id ? new Types.ObjectId(id) : null;
    const scope = "activity/" + view + (selected ? "/" + selected : ""), now = new Date();
    let until = now, cursor;
    // Bind each older page to the same recipient, view and upper time boundary.
    if (req.query.before !== undefined) {
        const parts = typeof req.query.before === "string" ? req.query.before.split("~") : [];
        const anchor = parts.length === 2 && decodeCursor(parts[0], owner, scope);
        cursor = anchor && decodeCursor(parts[1], owner, scope + "/" + parts[0]);
        if ((id && view !== "mentions") || !cursor) return res.status(400).json({ message: "Invalid activity page." });
        until = anchor.createdAt;
    }
    const [blocked, muted] = await Promise.all([Connection.hiddenUserIds(owner), Mute.distinct("actor", { recipient: owner })]);
    const hidden = [...blocked, ...muted];
    const requests = view === "requests";
    if (requests && selected && hidden.some(actor => actor.equals(selected))) return unavailable(res);
    const pipeline = requests ? incoming(owner, hidden, selected, until) : commentActivity(owner, hidden, selected, until, view === "mentions", selected && cursor);
    const model = requests ? Follow : Comment;
    if (!selected) {
        if (cursor) pipeline.push({ $match: olderThan(cursor) });
        pipeline.push({ $sort: byTime }, { $limit: pageSize + 1 });
    }
    const rows = await model.aggregate(pipeline);
    if (selected && !rows.length) return unavailable(res);
    if (selected && requests) return res.json(rows[0]);
    const limit = selected ? detailSize : pageSize;
    const items = rows.slice(0, limit);
    const anchor = encodeCursor({ createdAt: until, _id: owner }, owner, scope);
    const next = rows.length > limit ? anchor + "~" + encodeCursor(items.at(-1), owner, scope + "/" + anchor) : null;
    if (selected) return res.json({ postId: selected, comments: items, ...(view === "mentions" && { next }) });
    res.json({ items, next });
});
router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ message: "Could not load activity. Try again." });
});
module.exports = router;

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

function commentActivity(owner, hidden, postId, until) {
    const match = { postOwner: owner, deleted: false, sender: { $nin: hidden },
        createdAt: { $gt: new Date(Date.now() - month), $lte: until } };
    if (postId) match.post = postId;
    const source = [{ $match: match }, ...person("sender")];
    // Lists contain counts and dates. Only an explicit detail read selects comment text.
    if (!postId) source.push({ $group: { _id: "$post", count: { $sum: 1 }, createdAt: { $max: "$createdAt" } } });
    else source.push({ $sort: byTime }, { $limit: 5 });
    return [...source,
        { $lookup: { from: Post.collection.name, localField: postId ? "post" : "_id", foreignField: "_id",
            pipeline: [{ $match: { author: owner, deleted: false } }, { $project: { _id: 1 } }], as: "source" } },
        { $unwind: "$source" },
        { $project: postId ? { text: 1, createdAt: 1, username: "$person.username" } : { count: 1, createdAt: 1 } }
    ];
}

router.get(["/:view", "/:view/:id"], async (req, res) => {
    const { view, id } = req.params;
    if (!["requests", "comments"].includes(view) || (id && !isId(id))) return unavailable(res);
    const owner = new Types.ObjectId(req.user.userId);
    const selected = id ? new Types.ObjectId(id) : null;
    const scope = "activity/" + view, now = new Date();
    let until = now, cursor;
    // Bind each older page to the same recipient, view and upper time boundary.
    if (req.query.before !== undefined) {
        const parts = typeof req.query.before === "string" ? req.query.before.split("~") : [];
        const anchor = parts.length === 2 && decodeCursor(parts[0], owner, scope);
        cursor = anchor && decodeCursor(parts[1], owner, scope + "/" + parts[0]);
        if (id || !cursor) return res.status(400).json({ message: "Invalid activity page." });
        until = anchor.createdAt;
    }
    const [blocked, muted] = await Promise.all([Connection.hiddenUserIds(owner), Mute.distinct("actor", { recipient: owner })]);
    const hidden = [...blocked, ...muted];
    const requests = view === "requests";
    if (requests && selected && hidden.some(actor => actor.equals(selected))) return unavailable(res);
    const pipeline = requests ? incoming(owner, hidden, selected, until) : commentActivity(owner, hidden, selected, until);
    const model = requests ? Follow : Comment;
    if (selected) {
        const rows = await model.aggregate(pipeline);
        if (!rows.length) return unavailable(res);
        return res.json(requests ? rows[0] : { postId: selected, comments: rows });
    }
    if (cursor) pipeline.push({ $match: { $or: [{ createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } }] } });
    pipeline.push({ $sort: byTime }, { $limit: pageSize + 1 });
    const rows = await model.aggregate(pipeline);
    const items = rows.slice(0, pageSize);
    const anchor = encodeCursor({ createdAt: until, _id: owner }, owner, scope);
    const next = rows.length > pageSize ? anchor + "~" + encodeCursor(items.at(-1), owner, scope + "/" + anchor) : null;
    res.json({ items, next });
});
router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ message: "Could not load activity. Try again." });
});
module.exports = router;

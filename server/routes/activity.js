const { createHash } = require("node:crypto");
const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const { isId, postAudience } = require("../services/postAccess");
const Connection = require("../models/Connection");
const Mute = require("../models/NotificationMute");
const Notification = require("../models/Notification");
const Comment = require("../models/PostComment");
const Post = require("../models/Post");
const User = require("../models/userModel");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router();
const pageSize = 12;
const feedPageSize = 20;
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
        { $match: { recipient: owner, requester: actor, status: "pending" } },
        { $project: { actor: "$requester", kind: { $literal: "connection" }, createdAt: { $ifNull: ["$createdAt", { $toDate: "$_id" }] } } },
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
        { $match: postAudience(viewer, "postOwner", "source.audience") },
        { $match: { $or: [{ postOwner: viewer }, { publicThread: true }] } },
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

async function hiddenActors(owner) {
    const [blocked, muted] = await Promise.all([
        Connection.hiddenUserIds(owner),
        Mute.distinct("actor", { recipient: owner })
    ]);
    return [...blocked, ...muted];
}

function visibleNotificationFilter(owner, hidden) {
    return {
        recipient: owner,
        $or: [{ actor: null }, { actor: { $nin: hidden } }]
    };
}

const groupKey = { $cond: [
    { $and: [{ $eq: ["$type", "like"] }, { $ne: ["$target", ""] }] },
    { $concat: ["like:", "$target"] }, { $toString: "$_id" }
] };

async function countUnread(owner, hidden) {
    const [result] = await Notification.aggregate([
        { $match: { ...visibleNotificationFilter(owner, hidden), read: false } },
        { $lookup: { from: User.collection.name, localField: "actor", foreignField: "_id",
            pipeline: [{ $project: { _id: 1 } }], as: "person" } },
        { $match: { $or: [{ actor: null }, { "person.0": { $exists: true } }] } },
        { $group: { _id: groupKey } },
        { $count: "total" }
    ]);
    return result?.total || 0;
}

router.get("/unread", async (req, res) => {
    const owner = new Types.ObjectId(req.user.userId);
    const hidden = await hiddenActors(owner);
    const count = await countUnread(owner, hidden);
    res.json({ count, hasUnread: count > 0 });
});

// Acknowledge only the versions shown on this visit. New arrivals and
// subsequent likes on the same post must remain unread on other devices.
router.put("/seen", async (req, res) => {
    const owner = new Types.ObjectId(req.user.userId);
    const entries = req.body?.items;
    if (!Array.isArray(entries) || !entries.length || entries.length > 100 ||
        entries.some(row => typeof row?._id !== "string" || !isId(row._id) || typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt)))) {
        return res.status(400).json({ message: "Invalid notification selection." });
    }
    const scope = visibleNotificationFilter(owner, await hiddenActors(owner));
    const shown = await Notification.find({ ...scope, _id: { $in: entries.map(row => row._id) } })
        .select("createdAt type target").lean();
    const dates = new Map(entries.map(row => [row._id, Date.parse(row.createdAt)]));
    const matches = shown.filter(row => dates.get(String(row._id)) === +row.createdAt).map(row =>
        row.type === "like" && row.target
            ? { type: "like", target: row.target, createdAt: { $lte: row.createdAt } }
            : { _id: row._id, createdAt: row.createdAt });
    if (matches.length) {
        const result = await Notification.updateMany({ ...scope, read: false, $and: [{ $or: matches }] }, { $set: { read: true } });
        if (result.modifiedCount) req.app.locals.io?.to("user:" + String(owner)).emit("contentChanged", { kind: "activity" });
    }
    res.sendStatus(204);
});

router.put("/read", async (req, res) => {
    const owner = new Types.ObjectId(req.user.userId);
    await Notification.updateMany({ recipient: owner, read: false }, { $set: { read: true } });
    req.app.locals.io?.to("user:" + String(owner)).emit("contentChanged", { kind: "activity" });
    res.sendStatus(204);
});

router.put("/read/:id", async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    const owner = new Types.ObjectId(req.user.userId);
    const row = await Notification.findOne({ _id: req.params.id, recipient: owner }).select("type target read").lean();
    if (!row) return unavailable(res);
    if (row.type === "like" && row.target) {
        await Notification.updateMany({ recipient: owner, type: "like", target: row.target, read: false }, { $set: { read: true } });
    } else if (!row.read) {
        await Notification.updateOne({ _id: row._id, recipient: owner }, { $set: { read: true } });
    }
    req.app.locals.io?.to("user:" + String(owner)).emit("contentChanged", { kind: "activity" });
    res.sendStatus(204);
});

async function listNotifications(req, res) {
    const owner = new Types.ObjectId(req.user.userId);
    const unreadOnly = req.query.filter === "unread";
    const scope = "activity/notifications" + (unreadOnly ? "/unread" : "");
    const now = new Date();
    let until = now, cursor;
    if (req.query.before !== undefined) {
        const parts = typeof req.query.before === "string" ? req.query.before.split("~") : [];
        const anchor = parts.length === 2 && decodeCursor(parts[0], owner, scope);
        cursor = anchor && decodeCursor(parts[1], owner, scope + "/" + parts[0]);
        if (!cursor) return res.status(400).json({ message: "Invalid activity page." });
        until = anchor.createdAt;
    }

    const hidden = await hiddenActors(owner);
    const baseMatch = {
        ...visibleNotificationFilter(owner, hidden),
        createdAt: { $lte: until }
    };

    const pipeline = [
        { $match: baseMatch },
        { $sort: byTime },
        { $lookup: {
            from: User.collection.name,
            localField: "actor",
            foreignField: "_id",
            pipeline: [{ $project: { username: 1, profilePicture: 1 } }],
            as: "person"
        } },
        { $match: { $or: [{ actor: null }, { "person.0": { $exists: true } }] } },
        { $set: {
            actorName: { $ifNull: [{ $first: "$person.username" }, ""] },
            actorPicture: { $ifNull: [{ $first: "$person.profilePicture" }, ""] },
            groupKey
        } },
        { $group: {
            _id: "$groupKey",
            id: { $first: "$_id" },
            type: { $first: "$type" },
            target: { $first: "$target" },
            label: { $first: "$label" },
            read: { $min: "$read" },
            createdAt: { $max: "$createdAt" },
            actor: { $first: "$actor" },
            username: { $first: "$actorName" },
            profilePicture: { $first: "$actorPicture" },
            actorCount: { $sum: 1 }
        } },
        ...(unreadOnly ? [{ $match: { read: false } }] : []),
        { $project: {
            _id: "$id",
            type: 1,
            target: 1,
            label: 1,
            read: 1,
            createdAt: 1,
            actor: 1,
            username: 1,
            profilePicture: 1,
            actorCount: 1
        } },
        ...(cursor ? [{ $match: olderThan(cursor) }] : []),
        { $sort: byTime },
        { $limit: feedPageSize + 1 }
    ];

    const [rows, unreadCount] = await Promise.all([
        Notification.aggregate(pipeline),
        countUnread(owner, hidden)
    ]);
    const items = rows.slice(0, feedPageSize).map(row => ({
        ...row,
        _id: String(row._id),
        actor: row.actor ? String(row.actor) : null
    }));
    const anchor = encodeCursor({ createdAt: until, _id: owner }, owner, scope);
    const next = rows.length > feedPageSize
        ? anchor + "~" + encodeCursor({ createdAt: rows[feedPageSize - 1].createdAt, _id: rows[feedPageSize - 1]._id }, owner, scope + "/" + anchor)
        : null;
    if (cursor) return res.json({ items, next, unreadCount });
    // First-page groups can shrink, reorder or change read state while offline.
    // Re-check visibility before reusing anything, including on an unchanged cursor.
    const version = createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 24);
    const syncScope = scope + "/sync";
    const previous = decodeCursor(req.query.since, owner, syncScope);
    const sync = encodeCursor({ createdAt: until, _id: version }, owner, syncScope);
    if (previous?.id === version) return res.json({ unchanged: true, sync, next, unreadCount });
    res.json({ items, sync, next, unreadCount });
}

router.get("/", listNotifications);
router.get("/notifications", listNotifications);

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
    const hidden = await hiddenActors(owner);
    const requests = view === "requests";
    if (requests && selected && hidden.some(actor => actor.equals(selected))) return unavailable(res);
    const pipeline = requests ? incoming(owner, hidden, selected, until) : commentActivity(owner, hidden, selected, until, view === "mentions", selected && cursor);
    const model = requests ? Connection : Comment;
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

const express = require("express");
const { Types } = require("mongoose");
const Post = require("../models/Post");
const Comment = require("../models/PostComment");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const { mentionRecipients, suggestions } = require("../services/commentMentions");
const { isId, readablePost, PUBLIC } = require("../services/postAccess");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");
const { submitMessageReport } = require("../services/messageReport");
const { recordNotification } = require("../services/notifications");

const router = express.Router({ mergeParams: true });
const unavailable = res => res.status(404).json({ message: "Comments unavailable." });
const closed = res => res.status(409).json({ message: "Comments are turned off for this post." });
const keyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const pageSize = 10;

router.use(async (req, res, next) => {
    req.post = await readablePost(req.user.userId, req.params.id, "author audience commentsEnabled");
    if (!req.post) return unavailable(res);
    next();
});

router.get("/mention-suggestions", async (req, res) => {
    const { q = "" } = req.query;
    if (typeof q !== "string" || !/^[A-Za-z0-9_]{0,20}$/.test(q)) {
        return res.status(400).json({ message: "Invalid username prefix." });
    }
    if (req.post.commentsEnabled === false) return closed(res);
    res.set("Cache-Control", "private, no-store").json({ usernames: await suggestions(q, req.user.userId, req.post) });
});

// An owner may publish a photo later. Old replies were written for a restricted audience.
function threadFilter(req) {
    return String(req.post.author) === String(req.user.userId) ? {} : { publicThread: true };
}

async function hiddenSenders(viewer, owner) {
    const participants = [...new Set([String(viewer), String(owner)])];
    const groups = await Promise.all(participants.map(id => Connection.hiddenUserIds(id)));
    return groups.flatMap(ids => ids.slice(1));
}

router.get("/", async (req, res) => {
    const { _id: post, author, commentsEnabled } = req.post;
    const viewer = req.user.userId, scope = "comments/" + post;
    const filter = { ...threadFilter(req), post, deleted: false, sender: { $nin: await hiddenSenders(viewer, author) } };
    if (req.query.before !== undefined) {
        const cursor = decodeCursor(req.query.before, viewer, scope);
        if (!cursor) return res.status(400).json({ message: "Invalid comment page." });
        filter.$or = [{ createdAt: { $lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } }];
    }
    require("../services/contentChanged").watch(req, "comments:" + post);
    const rows = await Comment.aggregate([
        { $match: filter }, { $sort: { createdAt: -1, _id: -1 } },
        { $lookup: { from: User.collection.name, localField: "sender", foreignField: "_id",
            pipeline: [{ $project: { username: 1 } }], as: "person" } },
        { $unwind: "$person" }, { $limit: pageSize + 1 },
        { $project: { sender: 1, username: "$person.username", text: 1, createdAt: 1, requestId: 1 } }
    ]);
    const page = rows.slice(0, pageSize), isOwner = String(author) === String(viewer);
    res.json({ enabled: commentsEnabled !== false, isOwner,
        items: page.map(({ _id, username, text, createdAt, sender, requestId }) => ({
            ...(req.query.sync === "1" && String(sender) === String(viewer) && { requestId }),
            _id, username, text, createdAt, mine: String(sender) === String(viewer)
        })), next: rows.length > pageSize ? encodeCursor(page.at(-1), viewer, scope) : null });
});

router.put("/settings", async (req, res) => {
    const enabled = req.body?.enabled;
    if (String(req.post.author) !== String(req.user.userId)) return unavailable(res);
    if (typeof enabled !== "boolean") return res.status(400).json({ message: "Choose a comment setting." });
    const result = await Post.updateOne({ _id: req.post._id, author: req.user.userId, deleted: false },
        { $set: { commentsEnabled: enabled } });
    if (result.matchedCount) require("../services/contentChanged").changed(req, req.post, "comment");
    return result.matchedCount ? res.json({ enabled }) : unavailable(res);
});

router.post("/", async (req, res) => {
    const { requestId, text } = req.body || {};
    if (typeof requestId !== "string" || !keyPattern.test(requestId) ||
        typeof text !== "string" || !text.trim() || text.length > 500) {
        return res.status(400).json({ message: "Send a comment of 1–500 characters with a valid request ID." });
    }
    const sender = req.user.userId, key = { post: req.post._id, sender, requestId: requestId.toLowerCase() };
    const body = text.trim();
    const prior = () => Comment.findOne(key).select("deleted text").lean();
    function replay(row) {
        if (row.deleted || row.text !== body) return res.status(409).json({ message: "This comment request was already used." });
        return res.json({ id: row._id });
    }
    const existing = await prior();
    if (existing) return replay(existing);
    if (req.post.commentsEnabled === false) return closed(res);
    const minute = Math.floor(Date.now() / 60000);
    const used = new Set(await Comment.distinct("slot", { sender, minute }));
    const recipients = await mentionRecipients(body, sender, req.post);
    for (let slot = 0; slot < 8; slot++) {
        if (used.has(slot)) continue;
        let row;
        try {
            row = await Comment.create({ ...key, publicThread: req.post.audience === PUBLIC, postOwner: req.post.author, text: body, minute, slot,
                ...(recipients.length && { mentionRecipients: recipients }) });
        } catch (err) {
            if (err.code !== 11000) throw err;
            const raced = await prior();
            if (raced) return replay(raced);
            if (!err.keyPattern?.slot) throw err;
            continue;
        }
        const [post, accounts] = await Promise.all([
            readablePost(sender, req.params.id, "commentsEnabled"),
            User.distinct("_id", { _id: { $in: [sender, ...recipients] } })
        ]);
        const active = accounts.some(id => id.equals(sender));
        if (!post || !active || post.commentsEnabled === false) {
            await Comment.deleteOne({ _id: row._id });
            return post && active ? closed(res) : unavailable(res);
        }
        // Account cleanup may have finished between resolving the handles and inserting the comment.
        if (accounts.length < recipients.length + 1) {
            await Comment.updateOne({ _id: row._id }, { $pull: { mentionRecipients: { $nin: accounts } } });
        }
        require("../services/contentChanged").changed(req, req.post, "comment");
        if (String(sender) !== String(req.post.author)) {
            void recordNotification({ io: req.app.locals.io, recipient: req.post.author, actor: sender, type: "comment", target: String(req.post._id) });
        }
        for (const id of recipients) {
            void recordNotification({ io: req.app.locals.io, recipient: id, actor: sender, type: "mention", target: String(req.post._id) });
            if (String(id) !== String(req.post.author)) {
                req.app.locals.io?.to("user:" + id).emit("contentChanged", { kind: "activity" });
            }
        }
        return res.status(201).json({ id: row._id });
    }
    const raced = await prior();
    if (raced) return replay(raced);
    res.status(429).json({ message: "Eight comments per minute. Try again next minute." });
});

router.delete("/:commentId", async (req, res) => {
    if (!isId(req.params.commentId)) return unavailable(res);
    const filter = { _id: req.params.commentId, post: req.post._id };
    if (String(req.post.author) !== String(req.user.userId)) filter.sender = req.user.userId;
    // Keep the retry key so a late send cannot recreate a removed comment.
    const result = await Comment.updateOne(filter, { $set: { deleted: true }, $unset: { text: 1, mentionRecipients: 1 } });
    if (result.matchedCount) require("../services/contentChanged").changed(req, req.post, "comment");
    return result.matchedCount ? res.sendStatus(204) : unavailable(res);
});

router.post("/:messageId/reports", (req, res) => submitMessageReport(req, res, async () => {
    const hidden = await hiddenSenders(req.user.userId, req.post.author);
    const row = await Comment.findOne({ ...threadFilter(req), _id: req.params.messageId, post: req.post._id, deleted: false,
        sender: { $nin: hidden } }).select("post sender text createdAt").lean();
    return row && await User.exists({ _id: row.sender }) ? row : null;
}, "comment"));

module.exports = router;

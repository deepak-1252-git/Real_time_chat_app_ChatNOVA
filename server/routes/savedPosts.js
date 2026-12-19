const express = require("express");
const { Types } = require("mongoose");
const PostLike = require("../models/PostLike");
const PostSave = require("../models/PostSave");
const Post = require("../models/Post");
const User = require("../models/userModel");
const Connection = require("../models/Connection");
const { isId, readablePost, postAudience } = require("../services/postAccess");
const { decodeCursor, encodeCursor } = require("../services/historyCursor");

// Mounted after authentication and private response headers in the posts router.
const router = express.Router();
const unavailable = res => res.status(404).json({ message: "Post unavailable." });
const scope = "saved-posts";
const pageSize = 6;

router.get("/saved", async (req, res) => {
    const viewer = new Types.ObjectId(req.user.userId);
    const filter = { viewer };
    const byline = req.query.byline === "1";
    if (req.query.before !== undefined) {
        const cursor = decodeCursor(req.query.before, viewer, scope);
        if (!cursor) return res.status(400).json({ message: "Invalid saved posts page." });
        filter.$or = [{ createdAt: { $lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } }];
    }
    // Check today's audience before applying the page limit. A bookmark stores no copy of the post.
    const rows = await PostSave.aggregate([
        { $match: filter }, { $sort: { createdAt: -1, _id: -1 } },
        { $lookup: { from: Post.collection.name, localField: "post", foreignField: "_id",
            pipeline: [{ $match: { deleted: false } }, { $project: { author: 1, audience: 1, caption: 1, alt: 1, createdAt: 1 } }],
            as: "item" } }, { $unwind: "$item" },
        { $match: { $expr: { $eq: ["$author", "$item.author"] } } },
        { $lookup: { from: User.collection.name, localField: "author", foreignField: "_id",
            pipeline: [{ $project: { username: 1, ...(byline && { profilePicture: 1 }) } }], as: "person" } }, { $unwind: "$person" },
        { $lookup: { from: Connection.collection.name, localField: "pairKey", foreignField: "pairKey",
            pipeline: [{ $match: { status: "blocked" } }, { $project: { _id: 1 } }], as: "block" } },
        { $match: { ...postAudience(viewer, "author", "item.audience"), "block.0": { $exists: false } } },
        { $limit: pageSize + 1 },
        { $project: { createdAt: 1, item: 1, username: "$person.username", ...(byline && { profilePicture: "$person.profilePicture" }) } }
    ]);
    const page = rows.slice(0, pageSize);
    const items = page.map(row => ({ ...row.item, username: row.username, ...(byline && { profilePicture: row.profilePicture }), saved: true }));
    res.json({ items: req.query.include === "likes" ? await PostLike.summaries(items, viewer) : items,
        next: rows.length > pageSize ? encodeCursor(page.at(-1), viewer, scope) : null });
});

router.route("/:id/save").get(async (req, res) => {
    const viewer = req.user.userId;
    const row = await readablePost(viewer, req.params.id, "_id");
    if (!row) return unavailable(res);
    res.json({ saved: Boolean(await PostSave.exists({ viewer, post: row._id })) });
}).put(async (req, res) => {
    const viewer = req.user.userId;
    const row = await readablePost(viewer, req.params.id, "author");
    if (!row) return unavailable(res);
    const key = { viewer, post: row._id };
    let inserted;
    try {
        inserted = await PostSave.create({ ...key, author: row.author, pairKey: Connection.makePairKey(viewer, row.author) });
    } catch (err) {
        if (err.code !== 11000 || !err.keyPattern?.viewer || !err.keyPattern?.post) throw err;
    }
    const [visible, active] = await Promise.all([readablePost(viewer, req.params.id, "_id"), User.exists({ _id: viewer })]);
    if (!visible || !active) {
        if (inserted) await PostSave.deleteOne({ _id: inserted._id });
        return unavailable(res);
    }
    res.json({ saved: Boolean(await PostSave.exists(key)) });
}).delete(async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    // Forgetting one's own bookmark also works after the post becomes inaccessible.
    await PostSave.deleteOne({ viewer: req.user.userId, post: req.params.id });
    res.json({ saved: false });
});

module.exports = router;

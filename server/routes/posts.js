const express = require("express");
const protect = require("../middleware/authMiddleware");
const Post = require("../models/Post");
const PostSave = require("../models/PostSave");
const PostLike = require("../models/PostLike");
const User = require("../models/userModel");
const { isId, visibleTo, readablePost } = require("../services/postAccess");
const PostComment = require("../models/PostComment");
const { submitMessageReport } = require("../services/messageReport");
const publishPhoto = require("../services/publishPhoto");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router();
const publicFields = "_id author caption alt audience createdAt";
const unavailable = res => res.status(404).json({ message: "Post unavailable." });
router.use((_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    next();
}, protect);

router.use(require("./savedPosts"));
router.use("/:id/comments", require("./postComments"));
router.post("/:id/reports", (req, res) => submitMessageReport(req, res, async () => {
    const row = await readablePost(req.user.userId, req.params.id, "author createdAt caption alt photo");
    if (!row?.photo?.length) return null;
    return { _id: row._id, sender: row.author, createdAt: row.createdAt, text: row.caption || "",
        alt: row.alt, photo: row.photo };
}, "post"));

router.get("/by/:author", async (req, res) => {
    const viewer = req.user.userId;
    const author = req.params.author === "me" ? viewer : req.params.author.toLowerCase();
    if (!isId(author)) return unavailable(res);
    const filter = await visibleTo(viewer, author);
    if (!filter) return unavailable(res);
    const scope = "posts/" + author;
    if (req.query.before !== undefined) {
        const cursor = decodeCursor(req.query.before, viewer, scope);
        if (!cursor) return res.status(400).json({ message: "Invalid posts page." });
        filter.$or = [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor.id } }];
    }
    const rows = await Post.find(filter).select(publicFields).sort({ createdAt: -1, _id: -1 }).limit(7).lean();
    const items = rows.slice(0, 6);
    let page = req.query.include === "likes" ? await PostLike.summaries(items, viewer) : items;
    if (req.query.saved === "me") page = await PostSave.withSaved(page, viewer);
    res.json({ items: page, next: rows.length > items.length ? encodeCursor(items.at(-1), viewer, scope) : null });
});

async function readPost(req, res, image) {
    const row = await readablePost(req.user.userId, req.params.id, image ? "photo" : publicFields);
    if (!row) return unavailable(res);
    if (image) return res.type("image/jpeg").end(row.photo);
    if (req.query.view !== "detail") return res.json(row);
    const viewer = req.user.userId;
    const [author, [withReaction], saved] = await Promise.all([
        User.findById(row.author).select("username").lean(),
        PostLike.summaries([row.toObject()], viewer),
        PostSave.exists({ post: row._id, viewer })
    ]);
    if (!author) return unavailable(res);
    res.json({ ...withReaction, username: author.username, saved: Boolean(saved), isOwner: String(row.author) === String(viewer) });
}

async function postReaction(req, res) {
    const actor = req.user.userId;
    const row = await readablePost(actor, req.params.id, "author");
    if (!row) return unavailable(res);
    const key = { post: row._id, actor };
    let inserted;
    if (req.method === "PUT") {
        try { inserted = await PostLike.create({ ...key, author: row.author }); }
        catch (error) { if (error.code !== 11000 || !error.keyPattern?.actor) throw error; }
    } else if (req.method === "DELETE") {
        await PostLike.deleteOne(key);
    }
    if (req.method !== "GET") {
        const [visible, active] = await Promise.all([
            readablePost(actor, req.params.id, "_id"), User.exists({ _id: actor })
        ]);
        if (!visible || !active) {
            // Roll back only this insert; a newer like may already exist after an unlike.
            if (inserted) await PostLike.deleteOne({ _id: inserted._id });
            return unavailable(res);
        }
    }
    const [post] = await PostLike.summaries([{ _id: row._id }], actor);
    res.json(post.reaction);
}
router.route("/:id/like").get(postReaction).put(postReaction).delete(postReaction);
router.get("/:id", (req, res) => readPost(req, res, false));
router.get("/:id/photo", (req, res) => readPost(req, res, true));

router.post("/:requestId", publishPhoto(Post));

router.delete("/:id", async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    // Retain the request ID and consumed slot so a late retry cannot recreate deleted content.
    const result = await Post.updateOne({ _id: req.params.id, author: req.user.userId }, {
        $set: { deleted: true }, $unset: { photo: 1, caption: 1, alt: 1, audience: 1, digest: 1 }
    });
    if (!result.matchedCount) return unavailable(res);
    await Promise.all([PostSave.deleteMany({ post: req.params.id }), PostLike.deleteMany({ post: req.params.id }), PostComment.deleteMany({ post: req.params.id })]);
    res.sendStatus(204);
});

router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not complete the post request. Please try again." });
});
module.exports = router;

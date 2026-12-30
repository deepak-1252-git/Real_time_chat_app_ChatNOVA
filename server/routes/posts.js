const assets = require("../services/mediaAssets");
const express = require("express");
const protect = require("../middleware/authMiddleware");
const Post = require("../models/Post");
const PostSave = require("../models/PostSave");
const PostLike = require("../models/PostLike");
const User = require("../models/userModel");
const { isId, visibleTo, readablePost, PUBLIC } = require("../services/postAccess");
const PostComment = require("../models/PostComment");
const { submitMessageReport } = require("../services/messageReport");
const publishPhoto = require("../services/publishPhoto");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");
const { recordNotification, removeNotification } = require("../services/notifications");

const router = express.Router();
const publicFields = "_id author caption alt audience createdAt";
const unavailable = res => res.status(404).json({ message: "Post unavailable." });
router.use((_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    next();
}, protect);

router.use(require("./savedPosts"));
router.post("/:id/share", require("./sharePost"));
router.use("/:id/comments", require("./postComments"));
router.post("/:id/reports", (req, res) => submitMessageReport(req, res, async () => {
    const row = await readablePost(req.user.userId, req.params.id, "author createdAt caption alt photo mediaAsset");
    const photo = await assets.read(row, "post");
    if (!photo || !await readablePost(req.user.userId, req.params.id, "_id")) return null;
    return { _id: row._id, sender: row.author, createdAt: row.createdAt, text: row.caption || "",
        alt: row.alt, photo };
}, "post"));

router.get("/by/:author", async (req, res) => {
    const viewer = req.user.userId;
    const author = req.params.author === "me" ? viewer : req.params.author.toLowerCase();
    if (!isId(author)) return unavailable(res);
    const filter = await visibleTo(viewer, author);
    if (!filter) return unavailable(res);
    const size = req.query.limit === "20" ? 20 : 6;
    const scope = "posts/" + author;
    if (req.query.before !== undefined) {
        const cursor = decodeCursor(req.query.before, viewer, scope);
        if (!cursor) return res.status(400).json({ message: "Invalid posts page." });
        filter.$or = [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor.id } }];
    }
    require("../services/contentChanged").watch(req, "posts:" + author);
    const byline = req.query.byline === "1";
    const [rows, person] = await Promise.all([
        Post.find(filter).select(publicFields).sort({ createdAt: -1, _id: -1 }).limit(size + 1).lean(),
        byline ? User.findById(author).select("username profilePicture").lean() : null
    ]);
    if (byline && !person) return unavailable(res);
    const items = rows.slice(0, size);
    if (person) for (const row of items) {
        row.username = person.username;
        row.profilePicture = person.profilePicture;
    }
    const [likes, saves, counts] = await Promise.all([
        req.query.include === "likes" && PostLike.summaries(items, viewer),
        req.query.saved === "me" && PostSave.withSaved(items, viewer),
        req.query.counts === "1" && require("../services/postCounts")(items, viewer)
    ]);
    const page = items.map((post, i) => ({ ...post,
        ...(likes && { reaction: likes[i].reaction }), ...(saves && { saved: saves[i].saved }),
        ...(counts && { commentCount: counts.get(String(post._id)) || 0 }) }));
    res.json({ items: page, next: rows.length > items.length ? encodeCursor(items.at(-1), viewer, scope) : null });
});

async function readPost(req, res, image) {
    const row = await readablePost(req.user.userId, req.params.id, image ? "author photo mediaAsset" : publicFields);
    if (!row) return unavailable(res);
    if (image) {
        const data = await assets.read(row, "post");
        if (!data || !await readablePost(req.user.userId, req.params.id, "_id")) return unavailable(res);
        return res.type("image/jpeg").end(data);
    }
    if (req.query.view !== "detail") return res.json(row);
    const viewer = req.user.userId;
    const [author, [withReaction], saved] = await Promise.all([
        User.findById(row.author).select("username profilePicture").lean(),
        PostLike.summaries([row.toObject()], viewer),
        PostSave.exists({ post: row._id, viewer })
    ]);
    if (!author) return unavailable(res);
    res.json({ ...withReaction, username: author.username,
        ...(req.query.byline === "1" && { profilePicture: author.profilePicture }), saved: Boolean(saved), isOwner: String(row.author) === String(viewer) });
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
    if (req.method === "PUT") void recordNotification({ io: req.app.locals.io, recipient: row.author, actor, type: "like", target: String(row._id) });
    else if (req.method === "DELETE") void removeNotification({ io: req.app.locals.io, recipient: row.author, actor, type: "like", target: String(row._id) });
    res.json(post.reaction);
}
router.route("/:id/like").get(postReaction).put(postReaction).delete(postReaction);
router.get("/:id", (req, res) => readPost(req, res, false));
router.get("/:id/photo", (req, res) => readPost(req, res, true));

router.post("/:requestId", publishPhoto(Post));

router.put("/:id/audience", async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    if (req.body?.audience !== PUBLIC || req.body?.confirm !== true) {
        return res.status(400).json({ message: "Confirm that everyone signed in may view this post." });
    }
    const own = { _id: req.params.id, author: req.user.userId, deleted: false };
    const post = await Post.findOneAndUpdate({ ...own, audience: { $in: ["self", "followers"] } },
        { $set: { audience: PUBLIC } }, { returnDocument: "after", runValidators: true }).select("author audience").lean();
    if (post) require("../services/contentChanged").changed(req, post, "post");
    else if (!await Post.exists({ ...own, audience: PUBLIC })) return unavailable(res);
    res.sendStatus(204);
});

router.delete("/:id", async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    // Retain the request ID and consumed slot so a late retry cannot recreate deleted content.
    const result = await Post.findOneAndUpdate({ _id: req.params.id, author: req.user.userId }, {
        $set: { deleted: true }, $unset: { photo: 1, caption: 1, alt: 1, audience: 1, digest: 1 }
    }, { returnDocument: "before" }).select("author audience deleted").lean();
    if (!result) return unavailable(res);
    await assets.enqueue({ kind: "post", refId: result._id });
    if (!result.deleted) require("../services/contentChanged").changed(req, result, "post", true);
    await Promise.all([PostSave.deleteMany({ post: req.params.id }), PostLike.deleteMany({ post: req.params.id }), PostComment.deleteMany({ post: req.params.id }), require("../models/Notification").deleteMany({ type: { $in: ["like", "comment", "mention"] }, target: String(req.params.id) })]);
    res.sendStatus(204);
});

router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (assets.handle(err, res)) return;
    res.status(500).json({ message: "Could not complete the post request. Please try again." });
});
module.exports = router;

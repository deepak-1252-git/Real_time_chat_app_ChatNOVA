const express = require("express");
const multer = require("multer");
const { createHash } = require("node:crypto");
const protect = require("../middleware/authMiddleware");
const Post = require("../models/Post");
const PostLike = require("../models/PostLike");
const User = require("../models/userModel");
const { isId, visibleTo, readablePost } = require("../services/postAccess");
const PostComment = require("../models/PostComment");
const preparePhoto = require("../services/preparePhoto");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router();
const requestIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const publicFields = "_id author caption alt audience createdAt";
const unavailable = res => res.status(404).json({ message: "Post unavailable." });
const upload = multer({ storage: multer.memoryStorage(), limits: {
    fileSize: 3 * 1024 * 1024, files: 1, fields: 4, parts: 6, fieldSize: 6000
} }).single("photo");
const active = new Set();
const hourlyLimit = 6;

router.use((_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    next();
}, protect);

router.use("/:id/comments", require("./postComments"));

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
    const page = req.query.include === "likes" ? await PostLike.summaries(items, viewer) : items;
    res.json({ items: page, next: rows.length > items.length ? encodeCursor(items.at(-1), viewer, scope) : null });
});

async function readPost(req, res, image) {
    const row = await readablePost(req.user.userId, req.params.id, image ? "photo" : publicFields);
    if (!row) return unavailable(res);
    if (image) return res.type("image/jpeg").end(row.photo);
    res.json(row);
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

router.post("/:requestId", async (req, res) => {
    const author = req.user.userId, requestId = req.params.requestId.toLowerCase();
    if (!requestIdPattern.test(requestId)) return res.status(400).json({ message: "Invalid publish ID." });
    if (active.has(author) || active.size >= 4) return res.status(429).json({ message: "Upload busy. Retry shortly." });
    active.add(author);
    try {
        try { await new Promise((resolve, reject) => upload(req, res, err => err ? reject(err) : resolve())); }
        catch (err) {
            return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: "Choose one photo up to 3 MiB." });
        }
        const { audience, caption, alt, commentsEnabled } = req.body || {};
        if (commentsEnabled !== undefined && !["true", "false"].includes(commentsEnabled)) {
            return res.status(400).json({ message: "Choose whether to allow comments." });
        }
        if (!["followers", "self"].includes(audience) || typeof caption !== "string" || caption.length > 500 ||
            typeof alt !== "string" || !alt.trim() || alt.length > 160) {
            return res.status(400).json({ message: "Choose an audience, describe the photo (1–160 characters), and keep the caption within 500 characters." });
        }
        if (!req.file || !["image/jpeg", "image/png"].includes(req.file.mimetype)) {
            return res.status(415).json({ message: "Choose a JPEG or PNG image." });
        }
        const content = { audience, caption: caption.trim(), alt: alt.trim() };
        // Preserve existing publish keys for the default comment setting.
        if (commentsEnabled === "false") content.commentsEnabled = false;
        const digest = createHash("sha256").update(JSON.stringify([content, req.file.mimetype])).update(req.file.buffer).digest("hex");
        const prior = () => Post.findOne({ author, requestId }).select("digest deleted").lean();
        function replay(row) {
            if (row.deleted || row.digest !== digest) return res.status(409).json({ message: "This publish ID was already used." });
            return res.json({ id: row._id });
        }
        const existing = await prior();
        if (existing) return replay(existing);
        const hour = Math.floor(Date.now() / 3600000);
        const used = new Set(await Post.distinct("slot", { author, hour }));
        let photo;
        for (let slot = 0; slot < hourlyLimit; slot++) {
            if (used.has(slot)) continue;
            if (!photo) {
                try { photo = await preparePhoto(req.file.buffer, req.file.mimetype); }
                catch { return res.status(422).json({ message: "Choose a valid still JPEG or PNG up to 16 megapixels." }); }
            }
            try {
                const row = await Post.create({ author, requestId, digest, ...content, photo, hour, slot });
                if (!await User.exists({ _id: author })) {
                    await Post.deleteOne({ _id: row._id });
                    return unavailable(res);
                }
                return res.status(201).json({ id: row._id });
            } catch (err) {
                if (err.code !== 11000) throw err;
                const raced = await prior();
                if (raced) return replay(raced);
                if (!err.keyPattern?.slot) throw err;
            }
        }
        res.status(429).json({ message: "Six photos per hour. Try again next hour." });
    } finally { active.delete(author); }
});

router.delete("/:id", async (req, res) => {
    if (!isId(req.params.id)) return unavailable(res);
    // Retain the request ID and consumed slot so a late retry cannot recreate deleted content.
    const result = await Post.updateOne({ _id: req.params.id, author: req.user.userId }, {
        $set: { deleted: true }, $unset: { photo: 1, caption: 1, alt: 1, audience: 1, digest: 1 }
    });
    if (!result.matchedCount) return unavailable(res);
    await Promise.all([PostLike.deleteMany({ post: req.params.id }), PostComment.deleteMany({ post: req.params.id })]);
    res.sendStatus(204);
});

router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not complete the post request. Please try again." });
});
module.exports = router;

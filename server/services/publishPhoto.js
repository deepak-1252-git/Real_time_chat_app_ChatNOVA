const { PUBLIC, CONNECTED } = require("./postAccess");
const assets = require("./mediaAssets");
const cloud = require("./cloudMedia");
const multer = require("multer");
const { createHash } = require("node:crypto");
const User = require("../models/userModel");
const preparePhoto = require("./preparePhoto");

const requestIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const storyKeyPattern = new RegExp("^\\d{13}\\." + requestIdPattern.source.slice(1), "i");
const upload = multer({ storage: multer.memoryStorage(), limits: {
    fileSize: cloud.maxImage + 1, files: 1, fields: 4, parts: 6, fieldSize: 6000
} }).single("photo");
const hourlyLimit = 6;

module.exports = function publishPhoto(Model, { story = false } = {}) {
    const active = new Set();
    return async function publish(req, res) {
        const author = req.user.userId, requestId = req.params.requestId.toLowerCase();
        const issuedAt = story ? Number(requestId.split(".")[0]) : 0;
        if (!(story ? storyKeyPattern : requestIdPattern).test(requestId)) return res.status(400).json({ message: "Invalid publish ID." });
        if (active.has(author) || active.size >= 4) return res.status(429).json({ message: "Upload busy. Retry shortly." });
        active.add(author);
        try {
            const kind = story ? "story" : "post";
            const direct = req.is("application/json");
            if (!direct && !cloud.legacyWrites()) return res.status(415).json({ message: "Upload the photo using a signed request." });
            if (!direct) try { await new Promise((resolve, reject) => upload(req, res, err => err ? reject(err) : resolve())); }
            catch (err) {
                return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: "Choose one photo up to 10 MB." });
            }
            const { audience, caption: raw = story ? "" : undefined, alt, commentsEnabled } = req.body || {};
            // Multipart normalizes line breaks to CRLF. Count and store them like the textarea.
            const caption = typeof raw === "string" ? raw.replace(/\r\n?/g, "\n") : raw;
            if (story && commentsEnabled !== undefined) return res.status(400).json({ message: "Invalid story field." });
            if (commentsEnabled !== undefined && !["true", "false"].includes(commentsEnabled)) {
                return res.status(400).json({ message: "Choose whether to allow comments." });
            }
            if (story) {
                if (audience !== undefined && audience !== CONNECTED) {
                    return res.status(400).json({ message: "Stories are for connections only." });
                }
                if (typeof caption !== "string" || caption.length > 500 || (caption.match(/\S+/gu)?.length ?? 0) > 20) {
                    return res.status(400).json({ message: "Use up to 20 words and 500 characters for your story." });
                }
            } else if (audience !== PUBLIC || typeof caption !== "string" || caption.length > 500 ||
                typeof alt !== "string" || !alt.trim() || alt.length > 160) {
                return res.status(400).json({ message: "Check visibility, describe the photo (1–160 characters), and keep the caption within 500 characters." });
            }
            if (!direct && req.file?.size > cloud.maxImage) return res.sendStatus(413);
            if (!direct && (!req.file || !["image/jpeg", "image/png"].includes(req.file.mimetype))) {
                return res.status(415).json({ message: "Choose a JPEG or PNG image." });
            }
            const content = story ? { audience: CONNECTED, caption: caption.trim() }
                : { audience, caption: caption.trim(), alt: alt.trim() };
            // New clients render the transform into the JPEG. Keep the original
            // caption for accessibility, moderation and older stories.
            if (story && req.body?.captionEmbedded === "true" && content.caption) content.captionEmbedded = true;
            // Preserve existing publish keys for the default comment setting.
            if (commentsEnabled === "false") content.commentsEnabled = false;
            const asset = direct ? await assets.pending(author, kind, requestId, req.body.assetId) : null;
            const digest = createHash("sha256").update(JSON.stringify([content, direct ? "asset" : req.file.mimetype]))
                .update(direct ? String(asset._id) : req.file.buffer).digest("hex");
            const prior = () => Model.findOne({ author, requestId }).select("digest deleted expiresAt").lean();
            function replay(row) {
                if (row.deleted || row.digest !== digest || (story && row.expiresAt <= new Date())) return res.status(409).json({ message: "This publish ID was already used." });
                return res.json({ id: row._id });
            }
            const existing = await prior();
            if (existing) return replay(existing);
            if (story && (issuedAt > Date.now() || Date.now() - issuedAt > 3600000)) {
                return res.status(409).json({ message: "Publish window expired. Start a new story." });
            }
            // Generated display text is not part of the request fingerprint. A rename
            // between a successful write and a retry must not create a conflict.
            if (story) {
                const account = await User.findById(author).select("username").lean();
                if (!account) return res.status(404).json({ message: "Story unavailable." });
                content.alt = "Story by " + account.username;
            }
            const hour = Math.floor(Date.now() / 3600000);
            const used = new Set(await Model.distinct("slot", { author, hour }));
            let photo;
            for (let slot = 0; slot < hourlyLimit; slot++) {
                if (used.has(slot)) continue;
                if (!photo) {
                    if (direct) photo = await assets.verify(asset);
                    else try { photo = { photo: await preparePhoto(req.file.buffer, req.file.mimetype, { story, post: !story }) }; }
                    catch { return res.status(422).json({ message: story ? "Choose a valid 9:16 story photo up to 25 megapixels." : "Choose a valid 4:5 post photo up to 25 megapixels." }); }
                }
                try {
                    const row = await Model.create({ author, requestId, digest, ...content, ...photo, hour, slot });
                    if (!await User.exists({ _id: author })) {
                        await Model.deleteOne({ _id: row._id });
                        if (asset) await assets.enqueue({ _id: asset._id });
                        return res.status(404).json({ message: story ? "Story unavailable." : "Post unavailable." });
                    }
                    await assets.activate(asset, row);
                    require("./contentChanged").changed(req, row, story ? "story" : "post");
                    return res.status(201).json({ id: row._id });
                } catch (err) {
                    if (err.code !== 11000) throw err;
                    const raced = await prior();
                    if (raced) return replay(raced);
                    if (!err.keyPattern?.slot) throw err;
                }
            }
            const raced = await prior();
            if (raced) return replay(raced);
            res.status(429).json({ message: "Six photos per hour. Try again next hour." });
        } finally { active.delete(author); }
    };
};

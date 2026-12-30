const { chatLifetime } = require("../config/chatRetention");
const assets = require("../services/mediaAssets");
const cloud = require("../services/cloudMedia");
const { emitAlertTone } = require("../services/notificationSounds");
const express = require("express");
const { createHash } = require("node:crypto");
const Message = require("../models/Message");
const Connection = require("../models/Connection");
const protect = require("../middleware/authMiddleware");
const { validKey, chatPayload } = require("../services/chatSend");

const hourMs = 3600000;
const hourlyLimit = 12;
const activeUploads = new Set();
const isId = value => /^[a-f\d]{24}$/i.test(value);
const accepted = (a, b) => Connection.exists({ pairKey: Connection.makePairKey(a, b), status: "accepted" });

module.exports = function privateMedia({ kind, label, limit, types, outputType, prepare, typeError, readError, invalid }) {
    const router = express.Router();
    const readBytes = express.raw({ type: () => true, limit, inflate: false });
    const dataField = kind + "Data", digestField = kind + "Digest";
    const hourField = kind + "Hour", slotField = kind + "Slot";
    const unavailable = res => res.status(404).json({ message: label + " unavailable." });

    router.use(protect, (req, res, next) => {
        res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
        next();
    });
    router.get("/:id", async (req, res) => {
        const owner = String(req.user.userId);
        if (!isId(req.params.id)) return unavailable(res);
        const filter = { deleted: { $ne: true }, _id: req.params.id, [kind]: true, createdAt: { $gt: new Date(Date.now() - chatLifetime) },
            $or: [{ sender: owner }, { receiver: owner }] };
        const row = await Message.findOne(filter).select("sender receiver").lean();
        if (!row || !await accepted(row.sender, row.receiver)) return unavailable(res);
        const file = await Message.findOne(filter).select("+mediaAsset +" + dataField);
        const bytes = await assets.read(file, kind);
        if (!bytes || !await accepted(row.sender, row.receiver) || !await Message.exists(filter)) return unavailable(res);
        res.type(kind === "photo" && bytes[0] === 137 ? "image/png" : outputType).end(bytes);
    });

    function replay(res, row, peer, digest, replyTo, sticker) {
        if ((row.message === "Sticker") !== sticker || String(row.replyTo || "") !== (replyTo || "") || row.deleted || !row[kind] || String(row.receiver) !== peer || row[digestField] !== digest) {
            return res.status(409).json({ message: "This send ID was used for another message." });
        }
        return res.json({ message: chatPayload(row) });
    }

    router.post("/:peer/:key", async (req, res) => {
        const sender = String(req.user.userId), peer = req.params.peer.toLowerCase(), key = req.params.key;
        if (!validKey(key) || !isId(peer) || sender === peer) return res.status(400).json({ message: "Invalid or expired send." });
        if (!await accepted(sender, peer)) return unavailable(res);
        const replyTo = req.query.replyTo;
        const sticker = kind === "photo" && req.query.sticker === "1";
        const type = req.get("Content-Type");
        const direct = req.is("application/json");
        if (!direct && !cloud.legacyWrites()) return res.status(415).json({ message: "Upload media using a signed request." });
        if (!direct && !types.includes(type)) return res.status(415).json({ message: typeError });
        if (activeUploads.has(sender) || activeUploads.size >= 4) {
            return res.status(429).json({ message: "Uploads are busy. Retry shortly." });
        }
        activeUploads.add(sender);
        try {
            if (!direct) try { await new Promise((resolve, reject) => readBytes(req, res, err => err ? reject(err) : resolve())); }
            catch (err) { return res.status(err.status || 400).json({ message: readError }); }
            if (!direct && !Buffer.isBuffer(req.body)) return res.status(400).json({ message: invalid });
            const asset = direct ? await assets.pending(sender, kind, key, req.body.assetId, peer) : null;
            const digest = createHash("sha256").update(asset ? String(asset._id) : req.body).digest("hex");
            const prior = () => Message.findOne({ sender, clientMessageId: key }).select("+" + digestField).lean();
            const existing = await prior();
            if (existing) return replay(res, existing, peer, digest, replyTo, sticker);
            if (!await require("../services/messageExtras").directTarget(sender, peer, replyTo)) {
                return res.status(400).json({ message: "Original message unavailable." });
            }
            const hour = Math.floor(Date.now() / hourMs);
            const used = new Set(await Message.distinct(slotField, { sender, [kind]: true, [hourField]: hour }));
            let media;
            for (let slot = 0; slot < hourlyLimit; slot++) {
                if (used.has(slot)) continue;
                if (!media) {
                    if (asset) media = await assets.verify(asset, { sticker });
                    else try { media = await prepare(req.body, type, sticker); }
                    catch { return res.status(422).json({ message: invalid }); }
                }
                if (!await accepted(sender, peer)) return unavailable(res);
                const io = req.app.locals.io;
                const sockets = io?.sockets.adapter.rooms.get("user:" + peer);
                const isRead = [...(sockets || [])].some(id => io.sockets.sockets.get(id)?.activeChat === sender);
                let saved;
                try {
                    saved = await Message.create({
                        sender, receiver: peer, replyTo, clientMessageId: key, message: sticker ? "Sticker" : label, isRead,
                        [kind]: true, ...media, [digestField]: digest, [hourField]: hour, [slotField]: slot,
                        isDelivered: Boolean(sockets?.size), deliveredAt: sockets?.size ? new Date() : null
                    });
                } catch (err) {
                    if (err.code !== 11000) throw err;
                    const raced = await prior();
                    if (raced) return replay(res, raced, peer, digest, replyTo, sticker);
                    if (!err.keyPattern?.[slotField]) throw err;
                    continue;
                }
                if (asset) {
                    if (!await Connection.exists({ _id: asset.connection, status: "accepted" })) {
                        await Message.deleteOne({ _id: saved._id });
                        await assets.enqueue({ _id: asset._id });
                        return unavailable(res);
                    }
                    await assets.activate(asset, saved);
                }
                const payload = chatPayload(saved);
                io?.to("user:" + peer).emit("receiveMessage", payload);
                void emitAlertTone(io, "message", sender, peer);
                io?.to("user:" + sender).emit("messageSent", payload);
                return res.status(201).json({ message: payload });
            }
            return res.status(429).json({ message: "Hourly " + kind + " limit reached. Try again next hour." });
        } finally { activeUploads.delete(sender); }
    });
    router.use((err, req, res, next) => {
        if (res.headersSent) return next(err);
        if (assets.handle(err, res)) return;
        res.status(500).json({ message: "Could not complete the " + kind + " request. Try again." });
    });
    return router;
};

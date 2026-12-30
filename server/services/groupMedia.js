const express = require("express");
const { createHash } = require("node:crypto");
const GroupText = require("../models/GroupText");
const User = require("../models/userModel");
const cloud = require("./cloudMedia");
const assets = require("./mediaAssets");
const { visibleTexts } = require("./groupAccess");
const { prepareVoice, maxBytes } = require("./voiceNote");
const preparePhoto = require("./preparePhoto");
const busy = new Set();
const error = (status, message) => Object.assign(new Error(message), { mediaStatus: status });

// Validate membership before accepting bytes. Keep both existing storage modes.
async function prepare(req, res, sender, access, key, kind) {
    if (busy.has(sender) || busy.size >= 4) throw error(429, "Uploads busy. Retry shortly.");
    busy.add(sender);
    try {
        const voice = kind === "voice";
        const sticker = !voice && req.query.sticker === "1";
        const label = voice ? "Voice note" : sticker ? "Sticker" : "Photo";
        const direct = req.is("application/json");
        let asset;
        if (direct) {
            asset = await assets.pending(sender, kind, key, req.body.assetId, null,
                String(access.group._id), String(access.seat));
        } else {
            if (!cloud.legacyWrites()) throw error(415, "Use a signed upload.");
            const type = req.get("Content-Type");
            if (voice ? type !== "audio/wav" : !["image/jpeg", "image/png"].includes(type)) {
                throw error(415, "Unsupported attachment.");
            }
            const read = express.raw({ type: () => true, limit: voice ? maxBytes : 10000000, inflate: false });
            await new Promise((resolve, reject) => read(req, res, err => err
                ? reject(error(err.status || 400, "Could not read the attachment.")) : resolve()));
            if (!Buffer.isBuffer(req.body)) throw error(400, "Missing attachment.");
        }
        const mediaDigest = createHash("sha256").update(asset ? String(asset._id) : req.body).digest("hex");
        const previous = await GroupText.exists({ sender, clientMessageId: key });
        const mediaHour = Math.floor(Date.now() / 3600000);
        const used = await GroupText.distinct("mediaSlot", { sender, mediaKind: kind, mediaHour });
        const mediaSlot = Array.from({ length: 12 }, (_, n) => n).find(n => !used.includes(n));
        const fields = { mediaDigest, mediaKind: kind, mediaHour, mediaSlot };
        if (previous) return { label, fields, previous };
        if (mediaSlot === undefined) throw error(429, "Hourly group attachment limit reached.");
        if (asset) Object.assign(fields, await assets.verify(asset, { sticker }));
        else try {
            Object.assign(fields, voice ? prepareVoice(req.body) : { photoData: await preparePhoto(req.body, req.get("Content-Type"), { sticker }) });
        } catch { throw error(422, "Invalid photo or voice note."); }
        return { asset, fields, label };
    } finally { busy.delete(sender); }
}

async function attachment(id, viewer, messageId) {
    if (!/^[a-f0-9]{24}$/.test(messageId)) return null;
    const scope = await visibleTexts(id, viewer);
    if (!scope) return null;
    const filter = { ...scope.filter, _id: messageId, mediaKind: { $in: ["photo", "voice"] } };
    const row = await GroupText.findOne(filter).select("+mediaAsset +photoData +voiceData");
    if (!row || !await User.exists({ _id: row.sender })) return null;
    const bytes = await assets.read(row, row.mediaKind);
    if (!bytes) return null;
    const latest = await visibleTexts(id, viewer);
    if (!latest || !await GroupText.exists({ ...latest.filter, _id: row._id })) return null;
    return { kind: row.mediaKind, bytes };
}
module.exports = { prepare, attachment };

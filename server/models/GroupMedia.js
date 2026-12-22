const mongoose = require("mongoose");

// Embedded in the conversation row so the audience, retry key, attachment and
// 24-hour TTL are committed together. Inline bytes are for Mongo storage only.
module.exports = {
    mediaKind: { type: String, enum: ["photo", "voice"] },
    mediaAsset: { type: mongoose.Schema.Types.ObjectId, select: false },
    mediaDigest: { type: String, select: false },
    mediaHour: Number,
    mediaSlot: Number,
    voiceMs: Number,
    photoData: { type: Buffer, select: false },
    voiceData: { type: Buffer, select: false }
};

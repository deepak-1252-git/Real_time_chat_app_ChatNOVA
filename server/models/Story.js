const mongoose = require("mongoose");

const day = 24 * 60 * 60 * 1000;
const schema = new mongoose.Schema({
    mediaAsset: { type: mongoose.Schema.Types.ObjectId, select: false },
    author: { type: mongoose.Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    digest: String,
    audience: { type: String, enum: ["self", "followers", "connections"] },
    captionEmbedded: Boolean,
    caption: String, alt: String, photo: { type: Buffer, select: false },
    hour: { type: Number, required: true }, slot: { type: Number, required: true },
    deleted: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now, immutable: true },
    expiresAt: { type: Date, default: function () { return new Date(+this.createdAt + day); }, immutable: true }
}, { versionKey: false });

schema.index({ author: 1, requestId: 1 }, { unique: true });
schema.index({ author: 1, hour: 1, slot: 1 }, { unique: true });
schema.index({ author: 1, deleted: 1, createdAt: -1, _id: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model("Story", schema);

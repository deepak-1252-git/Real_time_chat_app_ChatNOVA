const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    mediaAsset: { type: mongoose.Schema.Types.ObjectId, select: false },
    author: { type: mongoose.Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    digest: String,
    audience: { type: String, enum: ["self", "followers", "everyone"] },
    commentsEnabled: { type: Boolean, default: true },
    caption: String,
    alt: String,
    photo: { type: Buffer, select: false },
    hour: { type: Number, required: true },
    slot: { type: Number, required: true },
    deleted: { type: Boolean, default: false }
}, { timestamps: true, versionKey: false });

schema.index({ author: 1, requestId: 1 }, { unique: true });
schema.index({ author: 1, hour: 1, slot: 1 }, { unique: true });
schema.index({ author: 1, deleted: 1, createdAt: -1, _id: -1 });
schema.index({ author: 1, deleted: 1, audience: 1, createdAt: -1, _id: -1 });
schema.index({ audience: 1, deleted: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model("Post", schema);

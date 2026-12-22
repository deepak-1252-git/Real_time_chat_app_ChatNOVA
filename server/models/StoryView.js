const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
    story: { type: ObjectId, required: true },
    viewer: { type: ObjectId, required: true },
    viewedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    reaction: { type: String, enum: ["👍", "❤️", "😂", "😮", "😢", "🔥"] }
}, { versionKey: false });
schema.index({ story: 1, viewer: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model("StoryView", schema);

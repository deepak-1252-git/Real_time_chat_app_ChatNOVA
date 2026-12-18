const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;

const schema = new mongoose.Schema({
    post: { type: id, required: true }, postOwner: { type: id, required: true },
    sender: { type: id, required: true }, requestId: { type: String, required: true },
    text: { type: String, maxlength: 500 }, createdAt: { type: Date, default: Date.now },
    publicThread: Boolean,
    mentionRecipients: { type: [id], default: undefined, select: false },
    deleted: { type: Boolean, default: false }, minute: Number, slot: Number
}, { versionKey: false });

schema.index({ post: 1, deleted: 1, createdAt: -1, _id: -1 });
schema.index({ sender: 1, post: 1, requestId: 1 }, { unique: true });
schema.index({ sender: 1, minute: 1, slot: 1 }, { unique: true });
schema.index({ postOwner: 1 });
schema.index({ postOwner: 1, deleted: 1, createdAt: -1, _id: -1 });
schema.index({ mentionRecipients: 1, deleted: 1, createdAt: -1, _id: -1 },
    { partialFilterExpression: { mentionRecipients: { $exists: true } } });
module.exports = mongoose.model("PostComment", schema);

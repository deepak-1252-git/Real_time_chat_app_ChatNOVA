const mongoose = require("mongoose");

const TYPES = [
    "connection_request",
    "connection_accept",
    "like",
    "comment",
    "mention",
    "story_reaction",
    "group_add",
    "missed_call",
    "report_update",
    "security"
];

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

const notificationSchema = new mongoose.Schema({
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    type: { type: String, enum: TYPES, required: true },
    target: { type: String, default: "", maxlength: 120 },
    label: { type: String, default: "", maxlength: 120 },
    read: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now }
}, { versionKey: false });

notificationSchema.index({ recipient: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipient: 1, read: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, type: 1, target: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: THIRTY_DAYS_SECONDS });

module.exports = mongoose.model("Notification", notificationSchema);
module.exports.TYPES = TYPES;

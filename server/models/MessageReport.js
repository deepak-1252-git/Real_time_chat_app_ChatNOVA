const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;

// Existing direct reports use their source message ID as the primary key.
const schema = new mongoose.Schema({
    _id: { type: id, required: true },
    reporter: { type: id, required: true },
    reviewState: { type: String, enum: ["queued", "assigned", "closed"] },
    reviewer: id,
    leaseId: id,
    leaseUntil: Date,
    outcome: { type: String, enum: ["violation", "no_violation", "insufficient_context"] },
    decisionReason: String,
    decidedAt: Date,
    appeal: new mongoose.Schema({
        submittedAt: Date, note: { type: String, maxlength: 500 },
        reviewer: id, leaseId: id, outcome: String, reasonCode: String, decidedAt: Date
    }, { _id: false }),
    reviewLog: { type: [new mongoose.Schema({
        reviewer: id, assignedAt: Date, until: Date, opens: Number, lastOpenedAt: Date
    })], default: undefined, select: false },
    group: id,
    groupMessage: id,
    comment: id,
    reportedPost: id,
    reportedStory: id,
    voiceEvidence: { type: Buffer, select: false },
    photoEvidence: { type: Buffer, select: false },
    photoAlt: { type: String, maxlength: 160 },
    post: id,
    target: { type: id, required: true },
    day: { type: String, required: true },
    slot: { type: Number, required: true },
    excerpt: { type: String, required: function () { return !this.reportedPost && !this.reportedStory; } },
    sentAt: { type: Date, required: true },
    reason: { type: String, required: true },
    details: { type: String, maxlength: 500, default: "" },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true }
}, { versionKey: false });

schema.index({ reporter: 1, day: 1, slot: 1 }, { unique: true });
schema.index({ reporter: 1, groupMessage: 1 }, { name: "one_group_report_per_viewer", unique: true,
    partialFilterExpression: { groupMessage: { $type: "objectId" } } });
schema.index({ reporter: 1, comment: 1 }, { unique: true, partialFilterExpression: { comment: { $type: "objectId" } } });
schema.index({ reporter: 1, reportedPost: 1 }, { unique: true,
    partialFilterExpression: { reportedPost: { $type: "objectId" } } });
schema.index({ reporter: 1, reportedStory: 1 }, { unique: true, partialFilterExpression: { reportedStory: { $type: "objectId" } } });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ target: 1 });
schema.index({ reporter: 1, createdAt: -1, _id: -1 });
schema.index({ reviewer: 1 }, { name: "one_assigned_case", unique: true, partialFilterExpression: { reviewState: "assigned" } });
schema.index({ reviewState: 1, createdAt: 1, _id: 1 });
schema.index({ reason: 1, reviewState: 1, createdAt: 1, _id: 1 }, { partialFilterExpression: { reason: "threat" } });
schema.statics.sourceType = function (row) {
    if (row.reportedStory) return "story";
    if (row.reportedPost) return "post";
    if (row.comment) return "comment";
    return row.group ? "group" : "direct";
};
module.exports = mongoose.model("MessageReport", schema);

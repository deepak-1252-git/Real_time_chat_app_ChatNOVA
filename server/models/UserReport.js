const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    reporter: { type: mongoose.Schema.Types.ObjectId, required: true },
    target: { type: mongoose.Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    slot: { type: Number, required: true },
    reason: { type: String, enum: ["spam", "harassment", "impersonation", "other"], required: true },
    details: { type: String, maxlength: 500, default: "" },
    status: { type: String, enum: ["open", "reviewed"], default: "open" }
}, { timestamps: true });
schema.index({ reporter: 1, day: 1, target: 1 }, { unique: true });
schema.index({ reporter: 1, day: 1, slot: 1 }, { unique: true });

module.exports = mongoose.model("UserReport", schema);

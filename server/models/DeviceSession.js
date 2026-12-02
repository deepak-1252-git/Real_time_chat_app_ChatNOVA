const mongoose = require("mongoose");

const deviceSessionSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    platform: { type: String, required: true },
    browser: String,
    authVersion: { type: Number, default: 0 },
    refreshVersion: Number,
    refreshDigest: String,
    rotatedAt: Date,
    persistent: Boolean,
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null }
}, { timestamps: true });

deviceSessionSchema.index({ userId: 1, revokedAt: 1, _id: -1 });
deviceSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("DeviceSession", deviceSessionSchema);

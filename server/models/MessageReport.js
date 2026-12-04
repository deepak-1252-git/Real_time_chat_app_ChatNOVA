const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;

// One recipient per direct message. Reusing the message ID makes concurrent retries idempotent.
const schema = new mongoose.Schema({
    _id: { type: id, required: true },
    reporter: { type: id, required: true },
    target: { type: id, required: true },
    day: { type: String, required: true },
    slot: { type: Number, required: true },
    excerpt: { type: String, required: true },
    sentAt: { type: Date, required: true },
    reason: { type: String, required: true },
    details: { type: String, maxlength: 500, default: "" },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true }
}, { versionKey: false });

schema.index({ reporter: 1, day: 1, slot: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ target: 1 });
module.exports = mongoose.model("MessageReport", schema);

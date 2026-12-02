const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    _id: String, // Canonical email, one pending signup per mailbox
    generation: String,
    digest: String,
    expiresAt: Date,
    lastQueuedAt: Date,
    deliverAt: Date
}, { versionKey: false });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ deliverAt: 1 }, { partialFilterExpression: { deliverAt: { $type: "date" } } });
module.exports = mongoose.model("SignupTicket", schema);

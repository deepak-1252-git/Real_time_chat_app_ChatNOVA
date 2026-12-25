const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;

// Durable upload reservations and the deletion queue share a record. Never add TTL
// here. MongoDB may have already expired the parent when a deletion is retried.
const schema = new mongoose.Schema({
    owner: { type: id, required: true }, peer: id, connection: id, group: id, membership: id,
    kind: { type: String, enum: ["post", "story", "photo", "voice", "icon"], required: true },
    refId: { type: id, required: true },
    publicId: { type: String, required: true, unique: true },
    key: { type: String, required: true }, hour: Number, slot: Number,
    bytes: { type: Number, required: true }, digest: { type: String, required: true },
    state: { type: String, enum: ["pending", "live", "deleting"], default: "pending" },
    issuedAt: { type: Date, required: true }, direct: { type: Boolean, default: true },
    deleteAfter: Date, nextCheck: { type: Date, required: true },
    lease: String, leaseUntil: Date, attempts: { type: Number, default: 0 }
}, { versionKey: false });
schema.index({ owner: 1, kind: 1, key: 1 }, { unique: true });
schema.index({ owner: 1, kind: 1, hour: 1, slot: 1 },
    { unique: true, partialFilterExpression: { slot: { $type: "number" } } });
schema.index({ kind: 1, refId: 1 });
schema.index({ peer: 1 });
schema.index({ state: 1, nextCheck: 1, _id: 1 });
schema.index({ state: 1, deleteAfter: 1 });
module.exports = mongoose.model("MediaAsset", schema);

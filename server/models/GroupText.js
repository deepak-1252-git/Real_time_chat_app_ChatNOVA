const mongoose = require("mongoose");
const oid = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
    group: { type: oid, required: true },
    owner: { type: oid, required: true },
    sender: { type: oid, required: true },
    senderSeat: { type: oid, required: true },
    deleted: Boolean,
    replyTo: oid,
    stickerId: String,
    reactions: [{ _id: false, seat: oid, emoji: String }],
    audience: { type: [oid], required: true },
    clientMessageId: { type: String, required: true },
    text: { type: String, required: true, maxlength: 4000 },
    createdAt: { type: Date, required: true }
}, { autoIndex: false });
schema.add(require("./GroupMedia"));
schema.index({ sender: 1, mediaKind: 1, mediaHour: 1, mediaSlot: 1 }, { unique: true,
    partialFilterExpression: { mediaSlot: { $type: "number" } } });
schema.index({ group: 1, audience: 1, createdAt: -1, _id: -1 });
schema.index({ sender: 1, clientMessageId: 1 }, { unique: true });
schema.index({ owner: 1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: require("../config/chatRetention").seconds });
module.exports = mongoose.model("GroupText", schema);

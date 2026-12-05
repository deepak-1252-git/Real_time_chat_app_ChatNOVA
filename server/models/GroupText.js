const mongoose = require("mongoose");
const oid = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
    group: { type: oid, required: true },
    owner: { type: oid, required: true },
    sender: { type: oid, required: true },
    senderSeat: { type: oid, required: true },
    audience: { type: [oid], required: true },
    clientMessageId: { type: String, required: true },
    text: { type: String, required: true, maxlength: 4000 },
    createdAt: { type: Date, required: true }
});
schema.index({ group: 1, audience: 1, createdAt: -1, _id: -1 });
schema.index({ sender: 1, clientMessageId: 1 }, { unique: true });
schema.index({ owner: 1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 86400 });
module.exports = mongoose.model("GroupText", schema);

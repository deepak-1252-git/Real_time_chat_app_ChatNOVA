const mongoose = require("mongoose");
const oid = mongoose.Schema.Types.ObjectId;
// Read position follows the current seat. Pulling the seat also removes its marker.
const readPosition = {
    muted: Boolean,
    lastReadAt: Date,
    lastReadId: oid
};
const seat = new mongoose.Schema({
    user: { type: oid, required: true },
    connection: { type: oid, required: true },
    ...readPosition,
    joinedAt: { type: Date, default: null }
});
const schema = new mongoose.Schema({
    name: { type: String, required: true },
    icon: oid,
    mediaAsset: { type: oid, select: false },
    iconData: { type: Buffer, select: false },
    owner: { type: oid, required: true },
    slot: { type: Number, required: true },
    ...readPosition, // owner
    seats: [seat]
}, { timestamps: true });
schema.index({ owner: 1, slot: 1 }, { unique: true });
schema.index({ owner: 1, name: 1 }, { unique: true });
schema.index({ owner: 1, _id: -1 });
schema.index({ "seats.user": 1, _id: -1 });
schema.index({ "seats.connection": 1 });

schema.statics.forgetConnection = function (id) {
    return this.updateMany({ "seats.connection": id }, { $pull: { seats: { connection: id } } });
};
module.exports = mongoose.model("PrivateGroup", schema);

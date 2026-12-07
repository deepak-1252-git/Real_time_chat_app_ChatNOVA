const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;

// One record per enrolled account coordinates OTP replay and the attempt budget across workers.
const schema = new mongoose.Schema({
    _id: id, windowStart: Date, attempts: Number, lastStep: Number,
    session: id, keyHash: String, seedTag: String, until: Date
}, { versionKey: false });
module.exports = mongoose.model("ReviewAccess", schema);

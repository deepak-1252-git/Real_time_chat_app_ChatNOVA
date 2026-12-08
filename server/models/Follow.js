const mongoose = require("mongoose");
const Connection = require("./Connection");

const oid = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
    follower: { type: oid, required: true },
    target: { type: oid, required: true },
    createdAt: { type: Date, default: Date.now, immutable: true },
    pairKey: { type: String, required: true },
    status: { type: String, required: true, enum: ["pending", "approved"], default: "pending" }
}, { versionKey: false });

schema.index({ follower: 1, target: 1 }, { unique: true });
schema.index({ follower: 1, status: 1, _id: -1 });
schema.index({ target: 1, status: 1, _id: -1 });
schema.index({ pairKey: 1 });

// Snapshot specific edges before checking the block. A delayed cleanup cannot delete
// a new request made after another worker has already finished unblocking the pair.
schema.statics.purgeBlockedPair = async function (pairKey) {
    const ids = await this.distinct("_id", { pairKey });
    if (ids.length && await Connection.exists({ pairKey, status: "blocked" })) {
        await this.deleteMany({ _id: { $in: ids } });
    }
};
module.exports = mongoose.model("Follow", schema);

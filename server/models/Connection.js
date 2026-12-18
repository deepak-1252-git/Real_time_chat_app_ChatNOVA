const mongoose = require("mongoose");

const connectionSchema = new mongoose.Schema(
    {
        requester: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        // Stable, direction-independent key prevents A->B and B->A duplicates.
        pairKey: {
            type: String,
            required: true
        },
        blockedBy: {
            type: [mongoose.Schema.Types.ObjectId],
            default: undefined
        },
        status: {
            type: String,
            enum: ["pending", "accepted", "blocked"],
            default: "pending",
            required: true
        }
    },
    { timestamps: true }
);

connectionSchema.index({ pairKey: 1 }, { unique: true });
connectionSchema.index({ recipient: 1, status: 1 });
connectionSchema.index({ requester: 1, status: 1 });

connectionSchema.index({ blockedBy: 1, _id: 1 }, { partialFilterExpression: { status: "blocked" } });

connectionSchema.statics.peersWithStatus = async function (owner, status) {
    const rows = await this.find({ status, $or: [{ requester: owner }, { recipient: owner }] })
        .select("requester recipient").lean();
    return rows.map(row => String(row.requester) === String(owner) ? row.recipient : row.requester);
};

connectionSchema.statics.hiddenUserIds = async function (owner) {
    return [owner, ...await this.peersWithStatus(owner, "blocked")];
};

connectionSchema.statics.makePairKey = function (userA, userB) {
    return [String(userA).toLowerCase(), String(userB).toLowerCase()].sort().join("_");
};

module.exports = mongoose.model("Connection", connectionSchema);

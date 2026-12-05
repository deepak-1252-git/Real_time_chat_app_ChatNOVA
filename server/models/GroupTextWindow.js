const mongoose = require("mongoose");
const limit = 30;
const schema = new mongoose.Schema({
    _id: String,
    user: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    keys: [String],
    expiresAt: { type: Date, required: true }
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// The budget outlives individual messages or groups. Retrying a reserved ID uses the same place.
schema.statics.reserve = async function (user, key, now) {
    const minute = Math.floor(+now / 60000);
    const filter = { _id: user + "/" + minute, $or: [{ keys: key }, { ["keys." + (limit - 1)]: { $exists: false } }] };
    const add = { $addToSet: { keys: key }, $setOnInsert: { user, expiresAt: new Date((minute + 2) * 60000) } };
    try {
        await this.updateOne(filter, add, { upsert: true });
        return true;
    } catch (err) {
        if (err.code !== 11000) throw err;
        // A full window and two simultaneous initial upserts can both produce a duplicate primary key.
        return (await this.updateOne(filter, { $addToSet: { keys: key } })).matchedCount > 0;
    }
};
module.exports = mongoose.model("GroupTextWindow", schema);

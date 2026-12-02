const mongoose = require("mongoose");
const { createHmac } = require("node:crypto");
const schema = new mongoose.Schema({ _id: String, count: Number, expiresAt: Date }, { versionKey: false });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const Bucket = mongoose.model("SignupQuota", schema);
async function allowed(key, limit) {
    const hour = Math.floor(Date.now() / 3600000);
    const id = createHmac("sha256", process.env.JWT_SECRET).update(JSON.stringify(["signup-quota", key, hour])).digest("hex");
    let result;
    const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((hour + 1) * 3600000) } };
    try {
        result = await Bucket.findByIdAndUpdate(id, update, { upsert: true, returnDocument: "after" }).lean();
    } catch (err) {
        if (err.code !== 11000) throw err;
        result = await Bucket.findByIdAndUpdate(id, update, { returnDocument: "after" }).lean();
    }
    return result.count <= limit;
}
module.exports = { allowed };

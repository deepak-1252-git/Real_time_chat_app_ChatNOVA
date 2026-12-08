const mongoose = require("mongoose");

const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
    viewer: { type: id, required: true },
    post: { type: id, required: true },
    author: { type: id, required: true },
    pairKey: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
}, { versionKey: false });

schema.index({ viewer: 1, post: 1 }, { unique: true });
schema.index({ viewer: 1, createdAt: -1, _id: -1 });
schema.index({ author: 1 });
schema.index({ post: 1 });

// Add only the requesting viewer's flag to an already authorized page.
schema.statics.withSaved = async function (posts, viewer) {
    if (!posts.length) return posts;
    const ids = await this.distinct("post", { viewer, post: { $in: posts.map(row => row._id) } });
    const saved = new Set(ids.map(String));
    return posts.map(row => ({ ...row, saved: saved.has(String(row._id)) }));
};

module.exports = mongoose.model("PostSave", schema);

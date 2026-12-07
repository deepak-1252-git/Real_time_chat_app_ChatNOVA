const mongoose = require("mongoose");

const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
    post: { type: id, required: true },
    actor: { type: id, required: true },
    author: { type: id, required: true }
}, { versionKey: false });
schema.index({ post: 1, actor: 1 }, { unique: true });
schema.index({ actor: 1 });
schema.index({ author: 1 });

// Only call with posts that have already passed the viewer's audience check.
schema.statics.summaries = async function (posts, viewer) {
    if (!posts.length) return [];
    const rows = await this.aggregate([
        { $match: { post: { $in: posts.map(post => post._id) } } },
        { $group: { _id: "$post", count: { $sum: 1 },
            liked: { $max: { $eq: ["$actor", new mongoose.Types.ObjectId(viewer)] } } } }
    ]);
    const states = new Map(rows.map(row => [String(row._id), { count: row.count, liked: row.liked }]));
    return posts.map(post => ({ ...post, reaction: states.get(String(post._id)) || { count: 0, liked: false } }));
};

module.exports = mongoose.model("PostLike", schema);

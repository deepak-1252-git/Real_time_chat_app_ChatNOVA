const Connection = require("../models/Connection");
const Comment = require("../models/PostComment");
const User = require("../models/userModel");

 
async function counts(items, viewer, blocked) {
    if (!items.length) return new Map();
    const owners = items.map(p => p.author);
    const [hidden, pairs] = await Promise.all([
        blocked || Connection.peersWithStatus(viewer, "blocked"),
        Connection.find({ status: "blocked", $or: [
            { requester: { $in: owners } }, { recipient: { $in: owners } }
        ] }).select("requester recipient").lean()
    ]);
    const filters = items.map(post => {
        const owner = String(post.author);
        const excluded = pairs.flatMap(p => String(p.requester) === owner ? [p.recipient] :
            String(p.recipient) === owner ? [p.requester] : []);
        return { post: post._id, ...(owner !== String(viewer) && { publicThread: true }),
            ...(excluded.length && { sender: { $nin: excluded } }) };
    });
    const rows = await Comment.aggregate([
        { $match: { deleted: false, sender: { $nin: hidden }, $or: filters } },
        { $group: { _id: { post: "$post", sender: "$sender" }, total: { $sum: 1 } } },
        { $lookup: { from: User.collection.name, localField: "_id.sender", foreignField: "_id",
            pipeline: [{ $project: { _id: 1 } }], as: "person" } },
        { $match: { "person.0": { $exists: true } } },
        { $group: { _id: "$_id.post", total: { $sum: "$total" } } }
    ]);
    return new Map(rows.map(row => [String(row._id), row.total]));
}
module.exports = counts;

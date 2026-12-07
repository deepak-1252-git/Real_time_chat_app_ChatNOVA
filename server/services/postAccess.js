const Post = require("../models/Post");
const User = require("../models/userModel");
const Follow = require("../models/Follow");
const Connection = require("../models/Connection");

const isId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

async function visibleTo(viewer, author) {
    if (String(viewer) === String(author)) return { author, deleted: false };
    const pairKey = Connection.makePairKey(viewer, author);
    const [follows, block, exists] = await Promise.all([
        Follow.exists({ follower: viewer, target: author, pairKey, status: "approved" }),
        Connection.exists({ pairKey, status: "blocked" }), User.exists({ _id: author })
    ]);
    return follows && !block && exists ? { author, deleted: false, audience: "followers" } : null;
}

async function readablePost(viewer, id, fields) {
    if (!isId(id)) return null;
    const post = await Post.findOne({ _id: id, deleted: false }).select("author").lean();
    if (!post) return null;
    const filter = await visibleTo(viewer, post.author);
    return filter ? Post.findOne({ ...filter, _id: post._id }).select(fields) : null;
}

module.exports = { isId, visibleTo, readablePost };

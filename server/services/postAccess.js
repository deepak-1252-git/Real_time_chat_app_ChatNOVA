const Post = require("../models/Post");
const User = require("../models/userModel");
const Connection = require("../models/Connection");

const PUBLIC = "everyone", CONNECTED = "connections";
const isId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

// Legacy and unknown audiences are owner-only, even for accepted connections.
function postAudience(viewer, author = "author", audience = "audience") {
    return { $or: [{ [author]: viewer }, { [audience]: PUBLIC }] };
}

const acceptedPeers = viewer => Connection.peersWithStatus(viewer, "accepted");

async function visibleTo(viewer, author, audience = PUBLIC) {
    if (String(viewer) === String(author)) return { author, deleted: false };
    const pairKey = Connection.makePairKey(viewer, author);
    const [edge, exists] = await Promise.all([
        Connection.findOne({ pairKey }).select("status").lean(), User.exists({ _id: author })
    ]);
    if (!exists || edge?.status === "blocked" || (audience === CONNECTED && edge?.status !== "accepted")) return null;
    return { author, deleted: false, audience };
}

async function readablePost(viewer, id, fields) {
    if (!isId(id)) return null;
    const post = await Post.findOne({ _id: id, deleted: false }).select("author").lean();
    if (!post) return null;
    const filter = await visibleTo(viewer, post.author);
    return filter ? Post.findOne({ ...filter, _id: post._id }).select(fields) : null;
}

module.exports = { isId, visibleTo, readablePost, postAudience, acceptedPeers, PUBLIC, CONNECTED };

const { Types } = require("mongoose");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const Post = require("../models/Post");
const { isId, PUBLIC } = require("../services/postAccess");
const { watch } = require("../services/contentChanged");

function relationFor(edge, viewer) {
    if (edge?.status === "accepted") return "connected";
    if (edge?.status !== "pending") return "none";
    return String(edge.requester) === String(viewer) ? "request_sent" : "request_received";
}

// Start at the viewer's accepted edges. Join on the indexed, direction-independent
// pair key. Never send a contact list or materialize all peer IDs in Node.
async function mutualConnections(viewer, target) {
    const self = new Types.ObjectId(viewer);
    const [result] = await Connection.aggregate([
        { $match: { status: "accepted", $or: [{ requester: self }, { recipient: self }] } },
        { $project: { peer: { $cond: [{ $eq: ["$requester", self] }, "$recipient", "$requester"] } } },
        { $match: { peer: { $ne: target } } },
        { $set: { key: { $cond: [
            { $lt: ["$peer", target] },
            { $concat: [{ $toString: "$peer" }, "_", String(target)] },
            { $concat: [String(target), "_", { $toString: "$peer" }] }
        ] } } },
        { $lookup: { from: Connection.collection.name, localField: "key", foreignField: "pairKey",
            pipeline: [{ $match: { status: "accepted" } }, { $project: { _id: 1 } }], as: "shared" } },
        { $match: { "shared.0": { $exists: true } } },
        { $lookup: { from: User.collection.name, localField: "peer", foreignField: "_id",
            pipeline: [{ $project: { _id: 0, username: 1, profilePicture: 1 } }], as: "person" } },
        { $unwind: "$person" },
        { $facet: {
            total: [{ $count: "count" }],
            preview: [{ $sort: { "person.username": 1, peer: 1 } }, { $limit: 3 }, { $replaceWith: "$person" }]
        } }
    ]);
    return { count: result.total[0]?.count || 0, preview: result.preview };
}

async function myProfile(req, res) {
    res.set("Cache-Control", "private, no-store");
    const viewer = String(req.user.userId);
    if (!isId(viewer)) return res.status(404).json({ message: "Profile unavailable." });
    try {
        const self = new Types.ObjectId(viewer);
        const [user, connectionCount, postCount] = await Promise.all([
            User.findById(self).select("username email profilePicture bio status lastSeen createdAt socialProfile").lean(),
            Connection.countDocuments({ status: "accepted", $or: [{ requester: self }, { recipient: self }] }),
            Post.countDocuments({ author: self, deleted: false })
        ]);
        if (!user) return res.status(404).json({ message: "Profile unavailable." });
        watch(req, "intro:" + viewer);
        watch(req, "posts:" + viewer);
        return res.json({
            userId: viewer,
            username: user.username,
            email: user.email || "",
            profilePicture: user.profilePicture || "",
            bio: user.bio || "",
            intro: user.socialProfile?.intro || "",
            introAudience: user.socialProfile?.audience || "self",
            status: user.status === "online" ? "online" : "offline",
            lastSeen: user.lastSeen || null,
            createdAt: user.createdAt || null,
            connectionCount,
            postCount
        });
    } catch {
        res.status(500).json({ message: "Could not load your profile. Try again." });
    }
}

async function peopleProfile(req, res) {
    res.set("Cache-Control", "private, no-store");
    const unavailable = () => res.status(404).json({ message: "Profile unavailable." });
    const viewer = String(req.user.userId);
    const id = req.params.id.toLowerCase();
    if (!isId(id) || id === viewer) return unavailable();
    try {
        const target = new Types.ObjectId(id);
        const pairKey = Connection.makePairKey(viewer, id);
        const edgeForPair = () => Connection.findOne({ pairKey }).select("status requester").lean();
        const [user, initial] = await Promise.all([
            User.findById(target).select("username profilePicture bio status lastSeen preferences.showOnlineStatus preferences.showLastSeen socialProfile").lean(),
            edgeForPair()
        ]);
        if (!user || initial?.status === "blocked") return unavailable();
        const [mutual, postCount] = await Promise.all([
            mutualConnections(viewer, target),
            Post.countDocuments({ author: target, deleted: false, audience: PUBLIC })
        ]);
        // A block or a change of relationship can race the aggregation.
        const edge = await edgeForPair();
        if (edge?.status === "blocked") return unavailable();
        watch(req, "intro:" + id);
        watch(req, "posts:" + id);
        return res.json({
            userId: id, username: user.username, profilePicture: user.profilePicture || "", bio: user.bio || "",
            intro: user.socialProfile?.audience === PUBLIC ? user.socialProfile.intro || "" : "",
            status: user.preferences?.showOnlineStatus === false ? null : user.status === "online" ? "online" : "offline",
            lastSeen: user.preferences?.showLastSeen === false ? null : user.lastSeen || null,
            relation: relationFor(edge, viewer), connectionId: edge ? String(edge._id) : null, mutual, postCount
        });
    } catch {
        res.status(500).json({ message: "Could not load this profile. Try again." });
    }
}

module.exports = { peopleProfile, myProfile, relationFor };

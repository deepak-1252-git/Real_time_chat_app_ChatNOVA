const { Types } = require("mongoose");
const Text = require("../models/GroupText");
const User = require("../models/userModel");
const Connection = require("../models/Connection");

const day = 86400000;
async function hiddenSenders(viewer) {
    return (await Connection.hiddenUserIds(viewer)).filter(user => String(user) !== String(viewer));
}

// Only groups already authorized by present() participate. Match each audience to
// its own group and seat, even when a guest has left and accepted a new invite.
async function inboxRows(page, visible, viewer) {
    const byId = new Map(page.map(g => [String(g._id), g]));
    const scopes = [], markers = [];
    const result = visible.map(({ id, name, role, ownerName, seatId }) => {
        const item = { id, name, role, ownerName, unread: 0, last: null };
        if (role === "invited") return item;
        const group = byId.get(String(id));
        const seat = seatId ? group.seats.find(s => s._id.equals(seatId)) : group;
        scopes.push({ group: id, audience: seat._id });
        if (seat.lastReadAt && seat.lastReadId) {
            markers.push({ case: { $eq: ["$group", id] }, then: { $or: [
                { $gt: ["$createdAt", seat.lastReadAt] },
                { $and: [{ $eq: ["$createdAt", seat.lastReadAt] }, { $gt: ["$_id", seat.lastReadId] }] }
            ] } });
        }
        return item;
    });
    if (!scopes.length) return result;
    const hidden = await hiddenSenders(viewer);
    const newer = markers.length ? { $switch: { branches: markers, default: true } } : true;
    // One indexed batch per page. Collapse repeated senders before looking up
    // usernames, so sender deletion hides both preview and count as in history.
    const rows = await Text.aggregate([
        { $match: { $or: scopes, sender: { $nin: hidden }, createdAt: { $gt: new Date(Date.now() - day) } } },
        { $project: { group: 1, sender: 1, createdAt: 1, preview: { $substrCP: ["$text", 0, 120] },
            unread: { $cond: [{ $and: [newer, { $ne: ["$sender", new Types.ObjectId(viewer)] }] }, 1, 0] } } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $group: { _id: { group: "$group", sender: "$sender" }, last: { $first: "$$ROOT" },
            unread: { $sum: "$unread" }, firstUnread: { $min: { $cond: ["$unread", "$createdAt", null] } } } },
        { $sort: { "last.createdAt": -1, "last._id": -1 } }
    ]).allowDiskUse(true);
    const users = await User.find({ _id: { $in: rows.map(r => r._id.sender) } }).select("username").lean();
    const names = new Map(users.map(u => [String(u._id), u.username]));
    const summaries = new Map(result.map(item => [String(item.id), item]));
    for (const { last, unread, firstUnread } of rows) {
        const author = names.get(String(last.sender));
        if (!author || +last.createdAt + day <= Date.now()) continue;
        const item = summaries.get(String(last.group));
        item.last ??= { author, mine: String(last.sender) === String(viewer), text: last.preview,
            createdAt: last.createdAt, expiresAt: new Date(+last.createdAt + day) };
        item.unread += unread;
        if (firstUnread) item.unreadUntil = Math.min(item.unreadUntil ?? Infinity, +firstUnread + day);
    }
    return result;
}

module.exports = { day, hiddenSenders, inboxRows };

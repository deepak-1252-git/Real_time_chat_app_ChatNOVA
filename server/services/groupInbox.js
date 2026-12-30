const { chatLifetime } = require("../config/chatRetention");
const { Types } = require("mongoose");
const Text = require("../models/GroupText");
const User = require("../models/userModel");
const Connection = require("../models/Connection");

const Group = require("../models/PrivateGroup");
const same = (a, b) => String(a) === String(b);

// Guests see the owner and their own membership. Only the owner can inspect invitees or the roster.
// Validate the exact accepted connection, including when a block/removal races with cleanup.
async function present(groups, viewer) {
    const relevant = group => same(group.owner, viewer) ? group.seats : group.seats.filter(s => same(s.user, viewer));
    const seats = groups.flatMap(relevant);
    const [connections, users] = await Promise.all([
        Connection.find({ _id: { $in: seats.map(s => s.connection) }, status: "accepted" }).select("_id").lean(),
        User.find({ _id: { $in: [...groups.map(g => g.owner), ...seats.map(s => s.user)] } }).select("username").lean()
    ]);
    const accepted = new Set(connections.map(c => String(c._id)));
    const names = new Map(users.map(u => [String(u._id), u.username]));
    const result = [];
    for (const group of groups) {
        if (!names.has(String(group.owner))) continue;
        const people = relevant(group).filter(s => accepted.has(String(s.connection)) && names.has(String(s.user)));
        const base = { id: group._id, ...(group.icon && { icon: group.icon }), name: group.name, ownerName: names.get(String(group.owner)) };
        if (same(group.owner, viewer)) {
            result.push({ ...base, role: "owner", seats: people.map(s => ({
                id: s._id, userId: s.user, username: names.get(String(s.user)), status: s.joinedAt ? "member" : "invited"
            })) });
        } else if (people.length) {
            result.push({ ...base, role: people[0].joinedAt ? "member" : "invited", seatId: people[0]._id });
        }
    }
    return result;
}


async function hiddenSenders(viewer) {
    return (await Connection.hiddenUserIds(viewer)).filter(user => String(user) !== String(viewer));
}

// Only groups already authorized by present() participate. Match each audience to
// its own group and seat, even when a guest has left and accepted a new invite.
async function inboxRows(page, visible, viewer, through = null) {
    const byId = new Map(page.map(g => [String(g._id), g]));
    const scopes = [], markers = [];
    const result = visible.map(({ id, name, role, ownerName, seatId, icon }) => {
        const item = { id, name, ...(icon && { icon }), role, ownerName, unread: 0, last: null };
        if (role === "invited") return item;
        const group = byId.get(String(id));
        const seat = seatId ? group.seats.find(s => s._id.equals(seatId)) : group;
        item.membership = seat._id; // Only this member’s own seat.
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
        { $match: { deleted: { $ne: true }, $or: scopes, sender: { $nin: hidden }, createdAt: { $gt: new Date(Date.now() - chatLifetime), ...(through && { $lte: through }) } } },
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
        if (!author || +last.createdAt + chatLifetime <= Date.now()) continue;
        const item = summaries.get(String(last.group));
        // Only the internal bulk reader needs the marker. Keep IDs out of previews.
        if (through && !item.last) item.readId = last._id;
        item.last ??= { author, mine: String(last.sender) === String(viewer), text: last.preview,
            createdAt: last.createdAt, expiresAt: new Date(+last.createdAt + chatLifetime) };
        item.unread += unread;
        if (firstUnread) item.unreadUntil = Math.min(item.unreadUntil ?? Infinity, +firstUnread + chatLifetime);
    }
    return result;
}

// Both single and bulk reads move forward only, on the exact same seat.
function readOperation(id, viewer, seat, row) {
    const owner = String(id) === String(seat);
    const advance = { $or: [{ lastReadAt: null }, { lastReadAt: { $lt: row.createdAt } },
        { lastReadAt: row.createdAt, lastReadId: { $lt: row._id } }] };
    const access = owner ? { owner: viewer, ...advance } :
        { seats: { $elemMatch: { _id: seat, user: viewer, joinedAt: { $type: "date" }, ...advance } } };
    const prefix = owner ? "" : "seats.$.";
    return { filter: { _id: id, ...access }, update: { $set: {
        [prefix + "lastReadAt"]: row.createdAt, [prefix + "lastReadId"]: row._id
    } }, timestamps: false };
}

async function readAllGroups(viewer, through) {
    // Use the inbox audience checks on every page, including groups outside
    // the loaded window. An invitation alone never grants a read position.
    const filter = { $or: [{ owner: viewer }, { "seats.user": viewer }] };
    for (;;) {
        const page = await Group.find(filter).sort({ _id: -1 }).limit(20).lean();
        if (!page.length) return;
        const visible = await present(page, viewer);
        const seats = new Map(visible.map(g => [String(g.id), g.seatId || g.id]));
        const rows = await inboxRows(page, visible, viewer, through);
        const updates = rows.filter(row => row.unread && row.readId).map(row => ({
            updateOne: readOperation(row.id, viewer, seats.get(String(row.id)), {
                _id: row.readId, createdAt: row.last.createdAt
            })
        }));
        if (updates.length) await Group.bulkWrite(updates, { ordered: false });
        if (page.length < 20) return;
        filter._id = { $lt: page.at(-1)._id };
    }
}

module.exports = { hiddenSenders, present, inboxRows, readOperation, readAllGroups };

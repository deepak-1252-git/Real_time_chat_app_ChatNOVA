const { chatLifetime } = require("../config/chatRetention");
const { sendPush, pushEnabled } = require("./mobilePush");
const Group = require("../models/PrivateGroup");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const { hiddenSenders } = require("./groupInbox");
const { quietNow } = require("./notificationSounds");

// A rejoin has a new seat ID. A message's audience is fixed at send time, including the owner's group-ID seat.
async function membership(id, viewer) {
    const group = await Group.findOne({ _id: id, $or: [{ owner: viewer },
        { seats: { $elemMatch: { user: viewer, joinedAt: { $type: "date" } } } }] }).select("owner seats muted").lean();
    if (!group) return null;
    if (String(group.owner) === viewer) return { group, seat: group._id };
    const entry = group.seats.find(s => String(s.user) === viewer && s.joinedAt);
    if (!entry || !await Connection.exists({ _id: entry.connection, status: "accepted" })) return null;
    return { group, seat: entry._id };
}

async function recipients(group, sender) {
    const guests = group.seats.filter(s => s.joinedAt);
    const [live, hidden] = await Promise.all([
        Connection.distinct("_id", { _id: { $in: guests.map(s => s.connection) }, status: "accepted" }),
        Connection.distinct("pairKey", { status: "blocked", pairKey: { $in:
            [group.owner, ...guests.map(s => s.user)].map(id => Connection.makePairKey(sender, id)) } })
    ]);
    const active = new Set(live.map(String));
    const blocked = new Set(hidden);
    return [{ user: group.owner, seat: group._id, muted: group.muted },
        ...guests.filter(s => active.has(String(s.connection))).map(s => ({ user: s.user, seat: s._id, muted: s.muted }))]
        .filter(s => !blocked.has(Connection.makePairKey(sender, s.user)));
}

// Reads and reports must agree on seat generation, send-time audience, current blocks and expiry.
async function visibleTexts(id, viewer) {
    const access = await membership(id, viewer);
    if (!access) return null;
    const hidden = await hiddenSenders(viewer);
    const filter = { deleted: { $ne: true }, group: access.group._id, audience: access.seat, sender: { $nin: hidden },
        createdAt: { $gt: new Date(Date.now() - chatLifetime) } };
    return { access, filter };
}

async function roster(group, viewer, io) {
    const people = await recipients(group, viewer);
    const users = await User.find({ _id: { $in: people.map(p => p.user) } })
        .select("username preferences.showOnlineStatus").lean();
    const byId = new Map(users.map(u => [String(u._id), u]));
    return people.flatMap(person => {
        const id = String(person.user);
        const user = byId.get(id);
        if (!user) return [];
        const online = user.preferences?.showOnlineStatus !== false && Boolean(io?.sockets.adapter.rooms.has("user:" + id));
        return [{ username: user.username, online, mine: id === viewer, owner: id === String(group.owner) }];
    });
}

function announce(io, group, people) {
    for (const { user } of people) io?.to("user:" + user).emit("groupHistoryChanged", String(group._id));
}

// Muting silences alerts, never the refresh that keeps the thread current.
async function alertMembers(io, group, sender, people) {
    try {
        const ids = people.filter(p => !p.muted && String(p.user) !== sender &&
            (pushEnabled() || io?.sockets.adapter.rooms.has("user:" + p.user))).map(p => p.user);
        if (!ids.length) return;
        const users = await User.find({ _id: { $in: ids } }).select("preferences").lean();
        const muted = new Set((await require("../models/NotificationMute").distinct("recipient",
            { recipient: { $in: ids }, actor: sender })).map(String));
        for (const user of users) {
            const p = user.preferences || {};
            if (muted.has(String(user._id)) || quietNow(p.quietHours, new Date())) continue;
            void sendPush(user._id, "group", group._id);
            if (p.notificationSound === false || p.messageSounds === false ||
                !io?.sockets.adapter.rooms.has("user:" + user._id)) continue;
            io.to("user:" + user._id).emit("notificationTone",
                { kind: "message", group: String(group._id), tone: p.notificationSoundType || "default" });
        }
    } catch { /* Alert delivery must never fail the message write. */ }
}

function bindTyping(io, socket) {
    let last = 0, current = null, revision = 0;
    socket.on("groupTyping", async data => {
        const { id, membership: seat, typing } = data || {};
        if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id) || typeof typing !== "boolean") return;
        if (typing ? Date.now() - last < 900 : current !== id) return;
        if (typing) last = Date.now();
        current = typing ? id : null;
        const turn = ++revision;
        try {
            const viewer = String(socket.userId);
            const access = await membership(id, viewer);
            if (!access || String(access.seat) !== seat) return;
            const [people, actor] = await Promise.all([recipients(access.group, viewer), User.findById(viewer).select("username").lean()]);
            if (!actor || turn !== revision || !socket.connected) return;
            for (const p of people) if (String(p.user) !== viewer) {
                io.to("user:" + p.user).emit("groupTyping", {
                    id, membership: String(p.seat), username: actor.username, typing
                });
            }
        } catch { /* Typing hints are ephemeral. */ }
    });
}
module.exports = { membership, recipients, visibleTexts, roster, bindTyping, announce, alertMembers };

const express = require("express");
const Group = require("../models/PrivateGroup");
const Text = require("../models/GroupText");
const Window = require("../models/GroupTextWindow");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const { submitMessageReport } = require("../services/messageReport");
const { validKey } = require("../services/chatSend");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router({ mergeParams: true });
const { day, hiddenSenders } = require("../services/groupInbox");
const pageSize = 30;
const unavailable = res => res.status(404).json({ message: "Group conversation unavailable." });

// A rejoin has a new seat ID. A message's audience is fixed at send time, including the owner's group-ID seat.
async function membership(id, viewer) {
    const group = await Group.findOne({ _id: id, $or: [{ owner: viewer },
        { seats: { $elemMatch: { user: viewer, joinedAt: { $type: "date" } } } }] }).select("owner seats").lean();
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
    return [{ user: group.owner, seat: group._id },
        ...guests.filter(s => active.has(String(s.connection))).map(s => ({ user: s.user, seat: s._id }))]
        .filter(s => !blocked.has(Connection.makePairKey(sender, s.user)));
}

// Reads and reports must agree on seat generation, send-time audience, current blocks and expiry.
async function visibleTexts(id, viewer) {
    const access = await membership(id, viewer);
    if (!access) return null;
    const hidden = await hiddenSenders(viewer);
    const filter = { group: access.group._id, audience: access.seat, sender: { $nin: hidden },
        createdAt: { $gt: new Date(Date.now() - day) } };
    return { access, filter };
}

router.post("/:messageId/reports", (req, res) => submitMessageReport(req, res, async () => {
    const viewer = String(req.user.userId);
    const scope = await visibleTexts(req.params.id, viewer);
    if (!scope || req.body?.membership !== String(scope.access.seat)) return null;
    const source = await Text.findOne({ ...scope.filter, _id: req.params.messageId })
        .select("group sender text createdAt").lean();
    return source && await User.exists({ _id: source.sender }) ? source : null;
}));

router.get("/", async (req, res) => {
    const viewer = String(req.user.userId);
    const scope = await visibleTexts(req.params.id, viewer);
    if (!scope) return unavailable(res);
    const { access, filter } = scope;
    const context = "group/" + access.group._id + "/" + access.seat;
    if (req.query.before !== undefined) {
        const boundary = decodeCursor(req.query.before, viewer, context);
        if (!boundary) return res.status(400).json({ message: "Invalid group history page." });
        filter.$or = [{ createdAt: { $lt: boundary.createdAt } }, { createdAt: boundary.createdAt, _id: { $lt: boundary.id } }];
    }
    const rows = await Text.find(filter).select("sender createdAt text").sort({ createdAt: -1, _id: -1 }).limit(pageSize + 1).lean();
    const page = rows.slice(0, pageSize);
    const users = await User.find({ _id: { $in: page.map(r => r.sender) } }).select("username").lean();
    const names = new Map(users.map(u => [String(u._id), u.username]));
    const next = rows.length > pageSize ? encodeCursor(page.at(-1), viewer, context) : null;
    const messages = page.reverse().filter(r => names.has(String(r.sender)) && +r.createdAt + day > Date.now())
        .map(r => ({ id: r._id, text: r.text, mine: String(r.sender) === viewer, author: names.get(String(r.sender)),
            createdAt: r.createdAt, expiresAt: new Date(+r.createdAt + day) }));
    res.json({ messages, next, membership: access.seat, serverTime: Date.now() });
});

// Acknowledge exactly the visible message, never a client clock or the newest row at write time.
router.put("/read", async (req, res) => {
    const viewer = String(req.user.userId);
    const id = req.body?.messageId;
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) {
        return res.status(400).json({ message: "A valid message ID is required." });
    }
    const scope = await visibleTexts(req.params.id, viewer);
    if (!scope || req.body?.membership !== String(scope.access.seat)) return unavailable(res);
    const row = await Text.findOne({ ...scope.filter, _id: id }).select("createdAt sender").lean();
    if (!row || !await User.exists({ _id: row.sender })) {
        return res.status(409).json({ message: "Refresh the conversation and try again." });
    }
    const { group, seat } = scope.access;
    const owner = String(group.owner) === viewer;
    const advance = { $or: [{ lastReadAt: null }, { lastReadAt: { $lt: row.createdAt } },
        { lastReadAt: row.createdAt, lastReadId: { $lt: row._id } }] };
    const access = owner ? { owner: viewer, ...advance } :
        { seats: { $elemMatch: { _id: seat, user: viewer, joinedAt: { $type: "date" }, ...advance } } };
    const prefix = owner ? "" : "seats.$.";
    const write = await Group.updateOne({ _id: group._id, ...access }, { $set: {
        [prefix + "lastReadAt"]: row.createdAt, [prefix + "lastReadId"]: row._id
    } }, { timestamps: false });
    if (write.modifiedCount) req.app.locals.io?.to("user:" + viewer).emit("groupReadChanged", String(group._id));
    res.sendStatus(204);
});

router.post("/", async (req, res) => {
    const sender = String(req.user.userId);
    const access = await membership(req.params.id, sender);
    if (!access || req.body?.membership !== String(access.seat)) return unavailable(res);
    const text = typeof req.body.text === "string" ? req.body.text.trim() : "";
    const key = req.body.clientMessageId;
    if (!text || text.length > 4000) return res.status(400).json({ message: "Use 1–4,000 characters." });
    if (!validKey(key)) return res.status(400).json({ message: "Send ID expired or invalid. Check history before editing and sending again." });
    const group = access.group;
    const prior = () => Text.findOne({ sender, clientMessageId: key }).select("group senderSeat text").lean();
    function replay(row) {
        if (String(row.group) !== String(group._id) || String(row.senderSeat) !== String(access.seat) || row.text !== text) {
            return res.status(409).json({ message: "Send ID already used for another message." });
        }
        return res.json({ id: row._id });
    }
    const existing = await prior();
    if (existing) return replay(existing);
    const audience = await recipients(group, sender);
    if (!audience.some(s => String(s.seat) === String(access.seat))) return unavailable(res);
    const now = new Date();
    if (!await Window.reserve(sender, key, now)) {
        return res.set("Retry-After", String(60 - now.getUTCSeconds())).status(429)
            .json({ message: "Group message limit reached. Try again next minute." });
    }
    let row;
    try {
        row = await Text.create({ group: group._id, owner: group.owner, sender, senderSeat: access.seat,
            audience: audience.map(s => s.seat), createdAt: now, text, clientMessageId: key });
    } catch (err) {
        if (err.code !== 11000) throw err;
        const raced = await prior();
        if (raced) return replay(raced);
        throw err;
    }
    // Clean up an in-flight send if group deletion or seat revocation won the race.
    const latest = await membership(group._id, sender);
    if (!latest || String(latest.seat) !== String(access.seat) || !await User.exists({ _id: sender })) {
        await Text.deleteOne({ _id: row._id });
        return unavailable(res);
    }
    const seats = new Set([String(group._id), ...latest.group.seats.filter(s => s.joinedAt).map(s => String(s._id))]);
    for (const person of audience) {
        if (seats.has(String(person.seat))) req.app.locals.io?.to("user:" + person.user).emit("groupHistoryChanged", String(group._id));
    }
    return res.status(201).json({ id: row._id });
});
module.exports = router;

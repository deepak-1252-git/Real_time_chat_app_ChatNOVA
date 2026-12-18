const express = require("express");
const Group = require("../models/PrivateGroup");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const { inboxRows } = require("../services/groupInbox");
const { recordNotification } = require("../services/notifications");
const protect = require("../middleware/authMiddleware");

const router = express.Router();
const ownerLimit = 8, guestLimit = 11, pageSize = 20;
const validId = value => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
const same = (a, b) => String(a) === String(b);
const unavailable = res => res.status(404).json({ message: "Group or invitation unavailable." });
const visibleTo = user => ({ $or: [{ owner: user }, { "seats.user": user }] });
function changed(req, groupId, ...users) {
    for (const id of new Set(users.map(String))) req.app.locals.io?.to("user:" + id).emit("groupsChanged", String(groupId));
}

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
        const base = { id: group._id, name: group.name, ownerName: names.get(String(group.owner)) };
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

router.use(protect, (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
for (const param of ["id", "peer", "seat"]) {
    router.param(param, (_req, res, next, value) => validId(value) ? next() : unavailable(res));
}

router.use("/:id/messages", require("./groupTexts"));

async function list(req, res, inbox) {
    const filter = visibleTo(req.user.userId);
    if (inbox && req.query.ids !== undefined) {
        const ids = typeof req.query.ids === "string" ? req.query.ids.split(",") : [];
        if (!ids.length || ids.length > pageSize || !ids.every(validId) || req.query.before !== undefined) {
            return res.status(400).json({ message: "Invalid group selection." });
        }
        filter._id = { $in: ids };
    }
    if (req.query.before !== undefined) {
        if (!validId(req.query.before)) return res.status(400).json({ message: "Invalid group page." });
        filter._id = { $lt: req.query.before };
    }
    const rows = await Group.find(filter).sort({ _id: -1 }).limit(pageSize + 1).lean();
    const page = rows.slice(0, pageSize);
    const groups = await present(page, req.user.userId);
    const next = rows.length > pageSize ? page.at(-1)._id : null;
    if (!inbox) return res.json({ groups, next });
    const summaries = await inboxRows(page, groups, req.user.userId);
    res.json({ groups: summaries, next, serverTime: Date.now() });
}

router.get("/", (req, res) => list(req, res, false));
router.get("/inbox", (req, res) => list(req, res, true));

router.get("/:id", async (req, res) => {
    const row = await Group.findOne({ _id: req.params.id, ...visibleTo(req.user.userId) }).lean();
    const [view] = row ? await present([row], req.user.userId) : [];
    if (!view) return unavailable(res);
    res.json(view);
});

router.post("/", async (req, res) => {
    const owner = req.user.userId;
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 60 || /\p{Cc}/u.test(name)) return res.status(400).json({ message: "Enter a group name of 1–60 characters." });
    const existing = () => Group.findOne({ owner, name }).select("_id").lean();
    const prior = await existing();
    if (prior) return res.json({ id: prior._id });
    const occupied = new Set(await Group.distinct("slot", { owner }));
    for (let slot = 0; slot < ownerLimit; slot++) {
        if (occupied.has(slot)) continue;
        try {
            const group = await Group.create({ owner, name, slot });
            if (!await User.exists({ _id: owner })) { await Group.deleteOne({ _id: group._id }); return unavailable(res); }
            changed(req, group._id, owner);
            return res.status(201).json({ id: group._id });
        } catch (err) {
            if (err.code !== 11000) throw err;
            const retry = await existing();
            if (retry) return res.json({ id: retry._id });
        }
    }
    const retry = await existing();
    if (retry) return res.json({ id: retry._id });
    res.status(429).json({ message: "You can own up to 8 groups." });
});

router.put("/:id/invitations/:peer", async (req, res) => {
    const owner = req.user.userId, peer = req.params.peer.toLowerCase();
    const group = { _id: req.params.id, owner };
    const snapshot = await Group.findOne(group).select("name seats").lean();
    if (same(owner, peer) || !snapshot) return unavailable(res);
    const link = await Connection.findOne({ pairKey: Connection.makePairKey(owner, peer), status: "accepted" }).select("_id").lean();
    if (!link) return unavailable(res);
    // A reconnection gets a new connection ID. It always requires fresh consent.
    const candidates = snapshot.seats.filter(s => snapshot.seats.length >= guestLimit ||
        (same(s.user, peer) && !same(s.connection, link._id)));
    if (candidates.length) {
        const live = await Connection.distinct("_id", { _id: { $in: candidates.map(s => s.connection) }, status: "accepted" });
        const liveIds = new Set(live.map(String));
        const stale = candidates.filter(s => !liveIds.has(String(s.connection))).map(s => s._id);
        if (stale.length) await Group.updateOne(group, { $pull: { seats: { _id: { $in: stale } } } });
    }
    const updated = await Group.updateOne({ ...group, "seats.user": { $ne: peer },
        ["seats." + (guestLimit - 1)]: { $exists: false } }, { $push: { seats: { user: peer, connection: link._id, joinedAt: null } } });
    if (!await Connection.exists({ _id: link._id, status: "accepted" })) {
        await Group.forgetConnection(link._id);
        return unavailable(res);
    }
    if (updated.modifiedCount) {
        changed(req, req.params.id.toLowerCase(), owner, peer);
        void recordNotification({ io: req.app.locals.io, recipient: peer, actor: owner, type: "group_add", target: req.params.id.toLowerCase(), label: snapshot.name });
    }
    else {
        const current = await Group.findOne(group).select("seats").lean();
        if (!current) return unavailable(res);
        if (!current.seats.some(s => same(s.connection, link._id))) {
            return res.status(409).json({ message: "All 12 places are occupied or reserved." });
        }
    }
    res.sendStatus(204);
});

router.put("/:id/seats/:seat/join", async (req, res) => {
    const member = req.user.userId;
    const seat = { _id: req.params.seat, user: member };
    const filter = { _id: req.params.id, seats: { $elemMatch: seat } };
    const group = await Group.findOne(filter).select("owner seats").lean();
    const entry = group?.seats.find(s => same(s._id, seat._id.toLowerCase()));
    if (!entry || !await Connection.exists({ _id: entry.connection, status: "accepted" })) return unavailable(res);
    const joined = await Group.updateOne({ _id: group._id, seats: { $elemMatch: { ...seat, joinedAt: null } } },
        { $currentDate: { "seats.$.joinedAt": true } });
    if (!joined.modifiedCount && !await Group.exists(filter)) return unavailable(res);
    if (joined.modifiedCount) changed(req, group._id, group.owner, member);
    res.sendStatus(204);
});

router.delete("/:id/seats/:seat", async (req, res) => {
    const viewer = req.user.userId, seat = req.params.seat;
    const group = await Group.findOneAndUpdate({ _id: req.params.id, "seats._id": seat,
        $or: [{ owner: viewer }, { seats: { $elemMatch: { _id: seat, user: viewer } } }] },
        { $pull: { seats: { _id: seat } } }, { returnDocument: "before" }).select("owner seats").lean();
    if (!group) return unavailable(res);
    changed(req, group._id, group.owner, group.seats.find(s => same(s._id, seat.toLowerCase())).user);
    res.sendStatus(204);
});

router.delete("/:id", async (req, res) => {
    const group = await Group.findOneAndDelete({ _id: req.params.id, owner: req.user.userId }).select("owner seats").lean();
    if (!group) return unavailable(res);
    await require("../models/GroupText").deleteMany({ group: group._id });
    changed(req, group._id, group.owner, ...group.seats.map(s => s.user));
    res.sendStatus(204);
});
router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ message: "Could not complete the group request. Try again." });
});
module.exports = router;

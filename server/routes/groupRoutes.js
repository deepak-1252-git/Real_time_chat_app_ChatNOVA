const express = require("express");
const Group = require("../models/PrivateGroup");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const access = require("../services/groupAccess");
const { inboxRows, present } = require("../services/groupInbox");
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

const assets = require("../services/mediaAssets");
const cloud = require("../services/cloudMedia");
const mongoose = require("mongoose");

router.get("/:id/icon/:icon", async (req, res) => {
    if (!validId(req.params.icon)) return unavailable(res);
    const filter = { _id: req.params.id, icon: req.params.icon, ...visibleTo(req.user.userId) };
    const row = await Group.findOne(filter).select("+mediaAsset +iconData");
    if (!row || !(await present([row], req.user.userId)).length) return unavailable(res);
    const bytes = row.mediaAsset ? await assets.read(row, "icon") : row.iconData;
    if (!bytes || !await Group.exists(filter)) return unavailable(res);
    res.set("X-Content-Type-Options", "nosniff").type("image/jpeg").end(bytes);
});

router.patch("/:id", async (req, res) => {
    const owner = String(req.user.userId);
    const scope = { _id: req.params.id, owner };
    const previous = await Group.findOne(scope).select("+mediaAsset").lean();
    if (!previous) return unavailable(res);
    const { name, icon } = req.body || {};
    const set = {}, unset = {};
    if (name !== undefined) {
        if (typeof name !== "string" || !name.trim() || name.trim().length > 60 || /\p{Cc}/u.test(name.trim())) {
            return res.status(400).json({ message: "Enter a group name of 1–60 characters." });
        }
        set.name = name.trim();
    }
    let asset;
    if (icon !== undefined) {
        // Prevent an older upload from silently replacing a newer icon.
        scope.icon = previous.icon || null;
        if (icon === null) {
            unset.icon = unset.mediaAsset = unset.iconData = 1;
        } else if (cloud.legacyWrites() && typeof icon.jpeg === "string" && icon.jpeg.length <= 88000) {
            const bytes = Buffer.from(icon.jpeg, "base64");
            if (!bytes.length || bytes.length > 65536) return res.status(400).json({ message: "Invalid group icon." });
            try {
                const image = require("sharp")(bytes, { limitInputPixels: 384 * 384, failOn: "warning" });
                const meta = await image.metadata();
                if (meta.format !== "jpeg" || meta.width !== meta.height) throw new Error();
                set.iconData = await image.resize(256, 256).jpeg({ quality: 80 }).toBuffer();
            } catch { return res.status(422).json({ message: "Choose a valid square JPEG." }); }
            set.icon = new mongoose.Types.ObjectId();
            unset.mediaAsset = 1;
        } else {
            if (typeof icon.key !== "string" || !validId(icon.assetId)) return unavailable(res);
            const id = String(previous._id);
            asset = await assets.pending(owner, "icon", icon.key, icon.assetId, null, id, id);
            if (asset.state !== "live") await assets.verify(asset);
            else if (!same(previous.mediaAsset, asset._id)) return unavailable(res);
            set.icon = set.mediaAsset = asset._id;
            unset.iconData = 1;
        }
    } else if (name === undefined) return res.status(400).json({ message: "Choose a name or icon." });
    let row;
    try {
        row = await Group.findOneAndUpdate(scope, { $set: set, $unset: unset }, { returnDocument: "after" }).lean();
    } catch (err) {
        if (err.code !== 11000) throw err;
        return res.status(409).json({ message: "You already own a group with this name. Choose another name." });
    }
    if (!row) return res.status(409).json({ message: "Group changed. Refresh and try again." });
    if (asset) await assets.activate(asset, row);
    if (icon !== undefined && previous.mediaAsset && !same(previous.mediaAsset, asset?._id)) {
        await assets.enqueue({ _id: previous.mediaAsset });
    }
    changed(req, row._id, owner, ...row.seats.map(s => s.user));
    res.sendStatus(204);
});

router.get("/:id/members", async (req, res) => {
    const viewer = String(req.user.userId);
    const member = await access.membership(req.params.id, viewer);
    if (!member) return unavailable(res);
    const { group, seat } = member;
    const own = same(group.owner, viewer) ? group : group.seats.find(s => same(s._id, seat));
    res.json({ membership: seat, muted: Boolean(own.muted), members: await access.roster(group, viewer, req.app.locals.io) });
});

router.put("/:id/mute", async (req, res) => {
    const viewer = String(req.user.userId);
    const member = await access.membership(req.params.id, viewer);
    if (!member || String(member.seat) !== req.body?.membership) return unavailable(res);
    if (typeof req.body.muted !== "boolean") return res.status(400).json({ message: "Invalid mute setting." });
    const owner = same(member.group.owner, viewer);
    const scope = owner ? { owner: viewer } : { seats: { $elemMatch: { _id: member.seat, user: viewer } } };
    const update = await Group.updateOne({ _id: req.params.id, ...scope },
        { $set: { [owner ? "muted" : "seats.$.muted"]: req.body.muted } });
    if (!update.matchedCount) return unavailable(res);
    req.app.locals.io?.to("user:" + viewer).emit("groupRosterChanged", req.params.id);
    res.sendStatus(204);
});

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
    // New clients create the group and reserve invitations in one insert.
    // Preserve the original name-only endpoint's idempotent response.
    const selecting = req.body.invitees !== undefined;
    const requested = selecting ? req.body.invitees : [];
    if (!Array.isArray(requested) || requested.length > guestLimit || !requested.every(validId)) {
        return res.status(400).json({ message: "Choose up to 11 connections." });
    }
    const ids = requested.map(value => value.toLowerCase());
    if (new Set(ids).size !== ids.length || ids.includes(String(owner))) {
        return res.status(400).json({ message: "Choose distinct connections." });
    }
    const keys = ids.map(id => Connection.makePairKey(owner, id));
    const links = keys.length ? await Connection.find({ pairKey: { $in: keys }, status: "accepted" }).select("pairKey").lean() : [];
    if (links.length !== keys.length) return res.status(409).json({ message: "Check your connections and choose members again." });
    const seats = ids.map((user, i) => ({ user, connection: links.find(link => link.pairKey === keys[i])._id, joinedAt: null }));
    const duplicate = group => selecting
        ? res.status(409).json({ message: "You already have a group with this name. Open it in Chats or choose another name." })
        : res.json({ id: group._id });
    const existing = () => Group.findOne({ owner, name }).select("_id").lean();
    const prior = await existing();
    if (prior) return duplicate(prior);
    const occupied = new Set(await Group.distinct("slot", { owner }));
    for (let slot = 0; slot < ownerLimit; slot++) {
        if (occupied.has(slot)) continue;
        try {
            const group = await Group.create({ owner, name, slot, seats });
            if (!await User.exists({ _id: owner })) { await Group.deleteOne({ _id: group._id }); return unavailable(res); }
            const live = seats.length ? await Connection.distinct("_id", {
                _id: { $in: seats.map(s => s.connection) }, status: "accepted"
            }) : [];
            const active = new Set(live.map(String));
            const guests = seats.filter(s => active.has(String(s.connection))).map(s => s.user);
            if (guests.length < seats.length) {
                const stale = seats.filter(s => !active.has(String(s.connection))).map(s => s.connection);
                await Group.updateOne({ _id: group._id }, { $pull: { seats: { connection: { $in: stale } } } });
            }
            changed(req, group._id, owner, ...guests);
            for (const recipient of guests) void recordNotification({
                io: req.app.locals.io, recipient, actor: owner, type: "group_add", target: String(group._id), label: name
            });
            return res.status(201).json({ id: group._id });
        } catch (err) {
            if (err.code !== 11000) throw err;
            const retry = await existing();
            if (retry) return duplicate(retry);
        }
    }
    const retry = await existing();
    if (retry) return duplicate(retry);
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
    if (joined.modifiedCount) {
        changed(req, group._id, group.owner, member);
        for (const seat of group.seats.filter(s => s.joinedAt)) req.app.locals.io?.to("user:" + seat.user).emit("groupRosterChanged", String(group._id));
    }
    res.sendStatus(204);
});

router.delete("/:id/seats/:seat", async (req, res) => {
    const viewer = req.user.userId, seat = req.params.seat;
    const group = await Group.findOneAndUpdate({ _id: req.params.id, "seats._id": seat,
        $or: [{ owner: viewer }, { seats: { $elemMatch: { _id: seat, user: viewer } } }] },
        { $pull: { seats: { _id: seat } } }, { returnDocument: "before" }).select("owner seats").lean();
    if (!group) return unavailable(res);
    for (const entry of group.seats.filter(s => s.joinedAt)) req.app.locals.io?.to("user:" + entry.user).emit("groupRosterChanged", String(group._id));
    changed(req, group._id, group.owner, group.seats.find(s => same(s._id, seat.toLowerCase())).user);
    res.sendStatus(204);
});

router.delete("/:id", async (req, res) => {
    const group = await Group.findOneAndDelete({ _id: req.params.id, owner: req.user.userId }).select("owner seats").lean();
    if (!group) return unavailable(res);
    await require("../services/mediaAssets").enqueue({ group: group._id });
    await require("../models/GroupText").deleteMany({ group: group._id });
    changed(req, group._id, group.owner, ...group.seats.map(s => s.user));
    res.sendStatus(204);
});
router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (require("../services/mediaAssets").handle(error, res)) return;
    res.status(500).json({ message: "Could not complete the group request. Try again." });
});
module.exports = router;

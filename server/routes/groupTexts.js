const { chatLifetime } = require("../config/chatRetention");
const express = require("express");
const Group = require("../models/PrivateGroup");
const Text = require("../models/GroupText");
const Window = require("../models/GroupTextWindow");
const User = require("../models/userModel");
const { submitMessageReport } = require("../services/messageReport");
const { validKey } = require("../services/chatSend");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");

const router = express.Router({ mergeParams: true });
const { readOperation } = require("../services/groupInbox");
const pageSize = 30;
const unavailable = res => res.status(404).json({ message: "Group conversation unavailable." });

const { membership, recipients, visibleTexts, announce, alertMembers } = require("../services/groupAccess");
const { erase, messageIds } = require("../services/eraseMessages");
const extra = require("../services/messageExtras");
const media = require("../services/groupMedia");
const assets = require("../services/mediaAssets");
router.post("/:messageId/reports", (req, res) => submitMessageReport(req, res, async () => {
    const viewer = String(req.user.userId);
    const scope = await visibleTexts(req.params.id, viewer);
    if (!scope || req.body?.membership !== String(scope.access.seat)) return null;
    const source = await Text.findOne({ ...scope.filter, _id: req.params.messageId })
        .select("group sender text createdAt mediaKind").lean();
    if (source?.mediaKind) {
        source.attachment = await media.attachment(req.params.id, viewer, req.params.messageId);
        if (!source.attachment) return null;
    }
    return source && await User.exists({ _id: source.sender }) ? source : null;
}));

router.get("/:messageId/attachment", async (req, res) => {
    const file = await media.attachment(req.params.id, String(req.user.userId), req.params.messageId);
    if (!file) return unavailable(res);
    res.set("X-Content-Type-Options", "nosniff").type(file.kind === "voice" ? "audio/wav" : file.bytes[0] === 137 ? "image/png" : "image/jpeg").end(file.bytes);
});

router.post("/delete", async (req, res) => {
    const sender = String(req.user.userId);
    const access = await membership(req.params.id, sender);
    if (!access || req.body?.membership !== String(access.seat)) return unavailable(res);
    const ids = messageIds(req.body);
    if (!ids) return res.status(400).json({ message: "Choose up to 100 messages." });
    if (!await erase(Text, { group: access.group._id, senderSeat: access.seat, sender }, ids)) return unavailable(res);
    announce(req.app.locals.io, access.group, await recipients(access.group, sender));
    res.sendStatus(204);
});

router.put("/:messageId/reaction", async (req, res) => {
    const viewer = String(req.user.userId);
    const emoji = req.body?.emoji;
    if (!["👍", "❤️", "😂", "😮", "😢", "🔥", null].includes(emoji) || !/^[a-f0-9]{24}$/.test(req.params.messageId)) {
        return res.status(400).json({ message: "Invalid reaction." });
    }
    const scope = await visibleTexts(req.params.id, viewer);
    if (!scope || req.body.membership !== String(scope.access.seat)) return unavailable(res);
    const { group, seat } = scope.access;
    const filter = { ...scope.filter, _id: req.params.messageId };
    const row = await Text.findOne(filter).select("sender audience").lean();
    if (!row || !await User.exists({ _id: row.sender })) return unavailable(res);
    // An explicit target makes retries idempotent. Replace one seat's reaction atomically.
    const keep = { $filter: { input: { $ifNull: ["$reactions", []] }, as: "r", cond: { $ne: ["$$r.seat", seat] } } };
    const reactions = emoji ? { $concatArrays: [keep, [{ seat, emoji }]] } : keep;
    const write = await Text.collection.updateOne({ ...filter, _id: row._id }, [{ $set: { reactions } }]);
    if (!write.matchedCount) return unavailable(res);
    const people = await recipients(group, viewer);
    announce(req.app.locals.io, group, people.filter(person => row.audience.some(a => String(a) === String(person.seat))));
    res.sendStatus(204);
});

router.get("/", async (req, res) => {
    const viewer = String(req.user.userId);
    const scope = await visibleTexts(req.params.id, viewer);
    if (!scope) return unavailable(res);
    const { access, filter } = scope;
    const parentFilter = { ...filter };
    const context = "group/" + access.group._id + "/" + access.seat;
    // Keep pagination and sync cursors distinct, bound to this viewer and
    // the current membership. Never trust the client to grant visibility.
    const syncScope = context + "/sync";
    const since = req.query.since === undefined ? null : decodeCursor(req.query.since, viewer, syncScope);
    if (req.query.since !== undefined && (!since || req.query.before !== undefined)) {
        return res.status(400).json({ message: "Invalid group sync cursor." });
    }
    if (req.query.before !== undefined) {
        const boundary = decodeCursor(req.query.before, viewer, context);
        if (!boundary) return res.status(400).json({ message: "Invalid group history page." });
        filter.$or = [{ createdAt: { $lt: boundary.createdAt } }, { createdAt: boundary.createdAt, _id: { $lt: boundary.id } }];
    }
    const rows = await Text.find(filter).select("sender createdAt text replyTo stickerId mediaKind voiceMs reactions clientMessageId").sort({ createdAt: -1, _id: -1 }).limit(pageSize + 1).lean();
    const page = rows.slice(0, pageSize);
    const parents = await extra.visibleParents(page, parentFilter);
    const users = await User.find({ _id: { $in: page.map(r => r.sender) } }).select("username").lean();
    const names = new Map(users.map(u => [String(u._id), u.username]));
    const next = rows.length > pageSize ? encodeCursor(page.at(-1), viewer, context) : null;
    const visibleSeats = new Set(page.some(row => row.reactions?.length)
        ? (await recipients(access.group, viewer)).map(p => String(p.seat)) : []);
    const messages = page.reverse().filter(r => names.has(String(r.sender)) && +r.createdAt + chatLifetime > Date.now())
        .map(r => ({ id: r._id, text: r.text,
            ...(r.stickerId && { stickerId: r.stickerId }),
            ...(r.replyTo && { replyTo: parents.has(String(r.replyTo)) ? r.replyTo : null }),
            ...(r.mediaKind === "photo" && { photo: true }), ...(r.voiceMs && { voiceMs: r.voiceMs }),
            ...(String(r.sender) === viewer && { clientMessageId: r.clientMessageId }),
            reactions: (r.reactions || []).filter(item => visibleSeats.has(String(item.seat)))
                .map(item => ({ emoji: item.emoji, mine: String(item.seat) === String(access.seat) })),
            mine: String(r.sender) === viewer, author: names.get(String(r.sender)),
            createdAt: r.createdAt, expiresAt: new Date(+r.createdAt + chatLifetime) }));
    const last = messages.at(-1);
    const sync = last ? encodeCursor({ createdAt: last.createdAt, _id: last.id }, viewer, syncScope) : null;
    const anchor = since ? messages.findIndex(m => String(m.id) === since.id &&
        +m.createdAt === +since.createdAt) : -1;
    const meta = { next, membership: access.seat, sync, serverTime: Date.now() };
    // Rebuild the authorized window on every read. Retained rows need only
    // mutable fields. Absent IDs are deleted, blocked, expired or paged out.
    if (anchor >= 0) {
        const retained = messages.slice(0, anchor + 1).map(({ id, author, reactions, replyTo }) => ({ id, author, reactions, replyTo }));
        return res.json({ ...meta, delta: true, retained, messages: messages.slice(anchor + 1) });
    }
    res.json({ ...meta, delta: false, messages });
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
    const operation = readOperation(group._id, viewer, seat, row);
    const write = await Group.updateOne(operation.filter, operation.update, { timestamps: false });
    if (write.modifiedCount) req.app.locals.io?.to("user:" + viewer).emit("groupReadChanged", String(group._id));
    res.sendStatus(204);
});

async function send(req, res) {
    const sender = String(req.user.userId);
    const access = await membership(req.params.id, sender);
    const { kind, key = req.body?.clientMessageId } = req.params;
    const seat = kind ? req.params.seat : req.body?.membership;
    if (!access || seat !== String(access.seat)) return unavailable(res);
    if (kind && !["photo", "voice"].includes(kind)) return unavailable(res);
    const fields = extra.extras(kind ? { replyTo: req.query.replyTo } : req.body || {});
    if (!fields) return res.status(400).json({ message: "Unknown sticker or reply." });
    const draft = fields.stickerId ? "Sticker" : typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!kind && (!draft || draft.length > 4000)) return res.status(400).json({ message: "Use 1–4,000 characters." });
    if (!validKey(key)) return res.status(400).json({ message: "Send ID expired or invalid. Check history before editing and sending again." });
    const upload = kind && await media.prepare(req, res, sender, access, key, kind);
    const text = upload ? upload.label : draft;
    const group = access.group;
    const prior = () => Text.findOne({ sender, clientMessageId: key }).select("group senderSeat text replyTo stickerId mediaKind deleted +mediaDigest").lean();
    function replay(row) {
        if (!extra.sameExtras(row, fields) || row.deleted || row.mediaKind !== kind || row.mediaDigest !== upload?.fields.mediaDigest ||
            String(row.group) !== String(group._id) || String(row.senderSeat) !== String(access.seat) || row.text !== text) {
            return res.status(409).json({ message: "Send ID already used for another message." });
        }
        return res.json({ id: row._id });
    }
    const existing = await prior();
    if (existing) return replay(existing);
    if (upload?.previous) return unavailable(res);
    if (!await extra.groupTarget(group._id, sender, seat, fields.replyTo)) {
        return res.status(400).json({ message: "Original message unavailable." });
    }
    const live = kind ? await membership(group._id, sender) : access;
    if (!live || String(live.seat) !== seat) return unavailable(res);
    const audience = await recipients(live.group, sender);
    if (!audience.some(s => String(s.seat) === String(access.seat))) return unavailable(res);
    const now = new Date();
    if (!await Window.reserve(sender, key, now)) {
        return res.set("Retry-After", String(60 - now.getUTCSeconds())).status(429)
            .json({ message: "Group message limit reached. Try again next minute." });
    }
    let row;
    try {
        row = await Text.create({ group: group._id, owner: group.owner, sender, senderSeat: access.seat,
            audience: audience.map(s => s.seat), createdAt: now, text, clientMessageId: key, ...fields, ...upload?.fields });
    } catch (err) {
        if (err.code !== 11000) throw err;
        const raced = await prior();
        if (raced) return replay(raced);
        if (err.keyPattern?.mediaSlot) return res.status(409).json({ message: "Another upload finished. Retry." });
        throw err;
    }
    // Clean up an in-flight send if group deletion or seat revocation won the race.
    const latest = await membership(group._id, sender);
    if (!latest || String(latest.seat) !== String(access.seat) || !await User.exists({ _id: sender })) {
        await Text.deleteOne({ _id: row._id });
        if (upload?.asset) await assets.enqueue({ _id: upload.asset._id });
        return unavailable(res);
    }
    if (upload?.asset) await assets.activate(upload.asset, row);
    const current = await recipients(latest.group, sender);
    const viewers = current.filter(p => row.audience.some(a => String(a) === String(p.seat)));
    announce(req.app.locals.io, group, viewers);
    void alertMembers(req.app.locals.io, group, sender, viewers);
    return res.status(201).json({ id: row._id });
}
router.post("/", send);
router.post("/attachments/:kind/:seat/:key", send);
module.exports = router;

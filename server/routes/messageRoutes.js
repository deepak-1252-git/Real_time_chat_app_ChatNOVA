const { chatLifetime } = require("../config/chatRetention");
const mongoose = require("mongoose");
const express = require("express");
const Message = require("../models/Message");
const Connection = require("../models/Connection");
const protect = require("../middleware/authMiddleware");
const { encodeCursor, decodeCursor } = require("../services/historyCursor");
const { readAllGroups } = require("../services/groupInbox");
const PAGE_SIZE = 50;
const router = express.Router();

const requireAcceptedConnection = async (currentUserId, otherUserId, res) => {
    const pairKey = Connection.makePairKey(currentUserId, otherUserId);
    const connected = await Connection.exists({ pairKey, status: "accepted" });
    if (!connected) {
        res.status(403).json({ success: false, message: "You must be connected to access this chat" });
        return false;
    }
    return true;
};

router.use("/:peer/actions", protect, require("./directActions"));
router.use("/photos", require("./chatPhotos"));
router.use("/voice", require("./chatVoice"));

router.get("/unread", protect, async (req, res) => {

    try {

        const currentUserId = req.user.userId;

        const acceptedConnections = await Connection.find({
            status: "accepted",
            $or: [{ requester: currentUserId }, { recipient: currentUserId }]
        }).select("requester recipient").lean();
        const connectedIds = acceptedConnections.map((item) =>
            String(item.requester) === String(currentUserId) ? item.recipient : item.requester
        );
        const self = new mongoose.Types.ObjectId(currentUserId);
        const cutoff = new Date(Date.now() - chatLifetime);
        const rows = await Message.aggregate([
            { $match: { deleted: { $ne: true }, createdAt: { $gt: cutoff }, $or: [
                { sender: self, receiver: { $in: connectedIds } },
                { receiver: self, sender: { $in: connectedIds } }
            ] } },
            { $sort: { createdAt: -1, _id: -1 } },
            { $group: {
                _id: { $cond: [{ $eq: ["$sender", self] }, "$receiver", "$sender"] },
                latest: { $first: { _id: "$_id", photo: "$photo", voiceMs: "$voiceMs", message: { $substrCP: ["$message", 0, 140] },
                    createdAt: "$createdAt", senderId: "$sender" } },
                unread: { $sum: { $cond: [{ $and: [{ $eq: ["$receiver", self] }, { $eq: ["$isRead", false] }] }, 1, 0] } }
            } }
        ]);
        const unreadCounts = {};
        const lastMessages = {};
        for (const row of rows) {
            lastMessages[row._id] = row.latest;
            if (row.unread) unreadCounts[row._id] = row.unread;
        }
        res.set("Cache-Control", "no-store").json({ success: true, unreadCounts, lastMessages });

    } catch (error) {

        console.error(
            "Unread count error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to load unread counts"
        });

    }

});

// The account and cutoff come from the authenticated request. A message
// arriving later stays unread even while the group's last page is being read.
router.put("/read-all", protect, async (req, res) => {
    const viewer = String(req.user.userId);
    const through = new Date();
    const io = req.app.locals.io;
    res.set("Cache-Control", "no-store");
    try {
        const peers = await Connection.peersWithStatus(viewer, "accepted");
        const filter = { receiver: viewer, sender: { $in: peers }, isRead: false,
            createdAt: { $gt: new Date(+through - chatLifetime), $lte: through } };
        const senders = await Message.distinct("sender", filter);
        if (senders.length) {
            await Message.updateMany({ ...filter, sender: { $in: senders } },
                { $set: { isRead: true, isDelivered: true } });
            for (const sender of senders) io?.to("user:" + sender).emit("messages-read", { readerId: viewer, through });
        }
        await readAllGroups(viewer, through);
        res.sendStatus(204);
    } catch {
        res.status(503).json({ message: "Couldn’t mark every conversation as read. Please retry." });
    } finally {
        io?.to("user:" + viewer).emit("inboxReadChanged");
    }
});

router.put("/read/:userId", protect, async (req, res) => {

    try {

        const { userId } = req.params;
        const currentUserId = req.user.userId;

        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }
        if (!(await requireAcceptedConnection(currentUserId, userId, res))) return;

        await Message.updateMany(
            {
                sender: userId,
                receiver: currentUserId,
                isRead: false
            },
            {
                $set: {
                    isRead: true,
                    isDelivered: true
                }
            }
        );

        res.json({
            success: true,
            message: "Messages marked as read"
        });

    } catch (error) {

        console.error(
            "Mark messages read error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to mark messages as read"
        });

    }

});

router.get("/:userId", protect, async (req, res) => {

    try {

        const { userId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        const currentUserId = req.user.userId;
        if (!(await requireAcceptedConnection(currentUserId, userId, res))) return;

        const started = new Date();
        const scope = "updates/" + userId.toLowerCase();
        const since = req.query.since === undefined ? null : decodeCursor(req.query.since, currentUserId, scope);
        if (req.query.since !== undefined && (!since || req.query.before !== undefined)) {
            return res.status(400).json({ success: false, message: "Invalid sync cursor." });
        }
        const filter = {
            createdAt: { $gt: new Date(Date.now() - chatLifetime) },
            $or: [
                {
                    sender: currentUserId,
                    receiver: userId
                },
                {
                    sender: userId,
                    receiver: currentUserId
                }
            ]
        };
        if (req.query.before !== undefined) {
            const boundary = decodeCursor(req.query.before, currentUserId, userId);
            if (!boundary) return res.status(400).json({ success: false, message: "Invalid history cursor." });
            filter.$and = [{ $or: [
                { createdAt: { $lt: boundary.createdAt } },
                { createdAt: boundary.createdAt, _id: { $lt: boundary.id } }
            ] }];
        }
        // Delivery, read and reaction writes also advance updatedAt. A large gap
        // falls back to a contiguous latest page with normal backwards pagination.
        let changed = null;
        if (since && since.createdAt <= started && started - since.createdAt < chatLifetime) {
            changed = await Message.find({ ...filter, updatedAt: { $gte: since.createdAt } })
                .limit(PAGE_SIZE + 1).lean();
        }
        // A deletion invalidates an incremental window, including older loaded pages.
        const delta = changed !== null && changed.length <= PAGE_SIZE && !changed.some(row => row.deleted);
        const batch = delta ? changed :
            await Message.find({ ...filter, deleted: { $ne: true } }).sort({ createdAt: -1, _id: -1 }).limit(PAGE_SIZE + 1).lean();
        const messages = delta ? batch : batch.slice(0, PAGE_SIZE).reverse();
        const nextCursor = batch.length > PAGE_SIZE ? encodeCursor(messages[0], currentUserId, userId) : null;
        const sync = encodeCursor({ createdAt: started, _id: userId.toLowerCase() }, currentUserId, scope);

        const formattedMessages = messages.map((msg) => ({
            ...(msg.replyTo && { replyTo: msg.replyTo }), ...(msg.stickerId && { stickerId: msg.stickerId }),
            ...(msg.photo && { photo: true }),
            ...(msg.voice && { voiceMs: msg.voiceMs }),
            _id: msg._id,
            senderId: msg.sender,
            clientMessageId: msg.clientMessageId,
            receiverId: msg.receiver,
            message: msg.message,
            reactions: (msg.reactions || []).map((reaction) => ({
                userId: String(reaction.user),
                emoji: reaction.emoji
            })),
            createdAt: msg.createdAt,
            isRead: msg.isRead,
            isDelivered: msg.isDelivered,
            deliveredAt: msg.deliveredAt
        }));

        res.set("Cache-Control", "no-store").json({
            success: true,
            nextCursor, sync, delta,
            messages: formattedMessages
        });

    } catch (error) {

        console.error("Message history error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to load messages"
        });

    }

});

module.exports = router;
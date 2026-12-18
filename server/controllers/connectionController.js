const { emitAlertTone } = require("../services/notificationSounds");
const { recordNotification, removeNotification } = require("../services/notifications");
const { relationFor } = require("./peopleProfile");
const mongoose = require("mongoose");
const User = require("../models/userModel");
const Connection = require("../models/Connection");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const formatUser = (user, relation = "none", currentUserId) => ({
    userId: String(user._id),
    username: user.username,
    profilePicture: user.profilePicture || "",
    status: user.preferences?.showOnlineStatus === false ? "offline" : (user.status || "offline"),
    bio: user.bio || "",
    lastSeen: user.preferences?.showLastSeen === false ? null : (user.lastSeen || null),
    relation
});

const emitToUser = (req, userId, event, payload) => {
    req.app.locals.io?.to(`user:${String(userId)}`).emit(event, payload);
};
const refreshPresence = (req) => req.app.locals.refreshOnlineUsers?.();

const discoverUsers = async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
        const currentUserId = String(req.user.userId);
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
        const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
        const filter = { _id: { $nin: await Connection.hiddenUserIds(currentUserId) } };
        if (q) filter.username = { $regex: escapeRegex(q), $options: "i" };

        const [users, total] = await Promise.all([
            User.find(filter).select("_id username profilePicture bio status lastSeen preferences.showOnlineStatus preferences.showLastSeen")
                .sort({ username: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
            User.countDocuments(filter)
        ]);

        const ids = users.map((user) => user._id);
        const connections = await Connection.find({
            pairKey: { $in: ids.map((id) => Connection.makePairKey(currentUserId, id)) }
        }).select("requester recipient status pairKey").lean();
        const byPair = new Map(connections.map((connection) => [connection.pairKey, connection]));

        return res.json({
            success: true,
            users: users.filter(user => byPair.get(Connection.makePairKey(currentUserId, user._id))?.status !== "blocked").map((user) => {
                const connection = byPair.get(Connection.makePairKey(currentUserId, user._id));
                return formatUser(user, relationFor(connection, currentUserId));
            }),
            pagination: { page, limit, total, hasMore: page * limit < total }
        });
    } catch (error) {
        console.error("Discover users error:", error);
        return res.status(500).json({ success: false, message: "Failed to discover users" });
    }
};

const sendRequest = async (req, res) => {
    try {
        const requesterId = String(req.user.userId);
        const recipientId = String(req.params.userId).toLowerCase();

        if (!isValidId(recipientId)) {
            return res.status(400).json({ success: false, message: "Invalid user ID" });
        }
        if (requesterId === recipientId) {
            return res.status(400).json({ success: false, message: "You cannot connect with yourself" });
        }

        const recipient = await User.findById(recipientId).select("_id");
        if (!recipient) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        const pairKey = Connection.makePairKey(requesterId, recipientId);
        let existing = await Connection.findOne({ pairKey }).lean();

        if (existing?.status === "blocked") return res.status(404).json({ message: "Account unavailable." });
        if (existing?.status === "accepted") {
            return res.status(409).json({ success: false, message: "You are already connected" });
        }
 
        if (existing?.status === "pending" && String(existing.requester) === recipientId) {
            const accepted = await Connection.findOneAndUpdate(
                { _id: existing._id, requester: recipientId, recipient: requesterId, status: "pending" },
                { $set: { status: "accepted" } },
                { returnDocument: "after" }
            );

            if (accepted) {
                const payload = { connectionId: String(accepted._id), userId: requesterId, acceptedBy: requesterId };
                emitToUser(req, requesterId, "connectionAccepted", payload);
                emitToUser(req, recipientId, "connectionAccepted", { ...payload, userId: recipientId });
                void recordNotification({ io: req.app.locals.io, recipient: recipientId, actor: requesterId, type: "connection_accept", target: String(accepted._id) });
                await refreshPresence(req);
                return res.json({
                    success: true,
                    message: "Connection request accepted",
                    connection: { id: String(accepted._id), status: "accepted" },
                    autoAccepted: true
                });
            }

            // Another request action won the race. Re-read before deciding the result.
            existing = await Connection.findOne({ pairKey }).lean();
            if (existing?.status === "accepted") {
                return res.status(409).json({ success: false, message: "You are already connected" });
            }
            if (existing) {
                return res.status(409).json({ success: false, message: "A connection request already exists" });
            }
        }

        if (existing?.status === "pending") {
            return res.status(409).json({ success: false, message: "Connection request already sent" });
        }

        const pendingCount = await Connection.countDocuments({
            requester: requesterId,
            status: "pending"
        });
        if (pendingCount >= 50) {
            return res.status(429).json({ success: false, message: "You have reached the limit of 50 pending requests" });
        }

        try {
            const connection = await Connection.create({
                requester: requesterId,
                recipient: recipientId,
                pairKey,
                status: "pending"
            });

            emitToUser(req, recipientId, "connectionRequestReceived", {
                connectionId: String(connection._id),
                requesterId
            });

            emitToUser(req, requesterId, "connectionRequestChanged", { userId: recipientId });
            void emitAlertTone(req.app.locals.io, "request", requesterId, recipientId, connection._id);
            void recordNotification({ io: req.app.locals.io, recipient: recipientId, actor: requesterId, type: "connection_request", target: String(connection._id) });
            return res.status(201).json({
                success: true,
                message: "Connection request sent",
                connection: { id: String(connection._id), status: connection.status }
            });
        } catch (error) {
            if (error?.code !== 11000) throw error;

            // The unique pair index is the final arbiter for concurrent A->B/B->A
            // requests. Only one request document can exist for this user pair.
            const raced = await Connection.findOne({ pairKey }).lean();
            if (!raced) {
                return res.status(409).json({ success: false, message: "A connection request is being processed; please retry" });
            }
            if (raced.status === "blocked") return res.status(404).json({ message: "Account unavailable." });
            if (raced.status === "accepted") {
                return res.status(409).json({ success: false, message: "You are already connected" });
            }

            if (String(raced.requester) === recipientId && String(raced.recipient) === requesterId) {
                const accepted = await Connection.findOneAndUpdate(
                    { _id: raced._id, requester: recipientId, recipient: requesterId, status: "pending" },
                    { $set: { status: "accepted" } },
                    { returnDocument: "after" }
                );

                if (accepted) {
                    const payload = { connectionId: String(accepted._id), userId: requesterId, acceptedBy: requesterId };
                    emitToUser(req, requesterId, "connectionAccepted", payload);
                    emitToUser(req, recipientId, "connectionAccepted", { ...payload, userId: recipientId });
                    void recordNotification({ io: req.app.locals.io, recipient: recipientId, actor: requesterId, type: "connection_accept", target: String(accepted._id) });
                    await refreshPresence(req);
                    return res.json({
                        success: true,
                        message: "Connection request accepted",
                        connection: { id: String(accepted._id), status: "accepted" },
                        autoAccepted: true
                    });
                }

                const latest = await Connection.findOne({ pairKey }).lean();
                if (latest?.status === "accepted") {
                    return res.status(409).json({ success: false, message: "You are already connected" });
                }
            }

            return res.status(409).json({ success: false, message: "Connection request already exists" });
        }
    } catch (error) {
        console.error("Send connection request error:", error);
        return res.status(500).json({ success: false, message: "Failed to send connection request" });
    }
};

const acceptRequest = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid connection ID" });
        const connection = await Connection.findOneAndUpdate(
            { _id: req.params.id, recipient: req.user.userId, status: "pending" },
            { $set: { status: "accepted" } }, { returnDocument: "after" }
        );
        if (!connection) return res.status(404).json({ success: false, message: "Pending request not found" });
        emitToUser(req, connection.requester, "connectionAccepted", { connectionId: String(connection._id), userId: String(connection.recipient) });
        emitToUser(req, connection.recipient, "connectionAccepted", { connectionId: String(connection._id), userId: String(connection.requester) });
        void recordNotification({ io: req.app.locals.io, recipient: connection.requester, actor: connection.recipient, type: "connection_accept", target: String(connection._id) });
        await refreshPresence(req);
        return res.json({ success: true, message: "Connection request accepted", connection: { id: String(connection._id), status: connection.status } });
    } catch (error) {
        console.error("Accept connection error:", error);
        return res.status(500).json({ success: false, message: "Failed to accept connection request" });
    }
};

const rejectRequest = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid connection ID" });
        const deleted = await Connection.findOneAndDelete({ _id: req.params.id, recipient: req.user.userId, status: "pending" });
        if (!deleted) return res.status(404).json({ success: false, message: "Incoming request not found" });
        emitToUser(req, deleted.requester, "connectionRemoved", { connectionId: String(deleted._id), userId: String(deleted.recipient), reason: "rejected" });
        emitToUser(req, deleted.recipient, "connectionRequestChanged", { userId: String(deleted.requester) });
        void removeNotification({ io: req.app.locals.io, recipient: deleted.recipient, actor: deleted.requester, type: "connection_request", target: String(deleted._id) });
        return res.json({ success: true, message: "Connection request rejected" });
    } catch (error) {
        console.error("Reject connection error:", error);
        return res.status(500).json({ success: false, message: "Failed to reject connection request" });
    }
};

const removeConnection = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid connection ID" });
        const expected = req.query.status;
        if (expected !== undefined && !["pending", "accepted"].includes(expected)) {
            return res.status(400).json({ success: false, message: "Invalid connection state" });
        }
        // A stale Cancel click must not remove a request that was just accepted.
        const member = expected === "pending" ? { requester: req.user.userId } :
            { $or: [{ requester: req.user.userId }, { recipient: req.user.userId }] };
        const deleted = await Connection.findOneAndDelete({
            _id: req.params.id, status: expected ?? { $in: ["pending", "accepted"] }, ...member
        });
        if (!deleted) return res.status(404).json({ success: false, message: "Connection not found" });
        await require("../models/PrivateGroup").forgetConnection(deleted._id);
        if (deleted.status === "pending") void removeNotification({ io: req.app.locals.io, recipient: deleted.recipient, actor: deleted.requester, type: "connection_request", target: String(deleted._id) });
        const currentUserId = String(req.user.userId);
        const otherUserId = String(deleted.requester) === currentUserId ? String(deleted.recipient) : String(deleted.requester);
        req.app.locals.revokeCall(currentUserId, otherUserId);
        const payload = { connectionId: String(deleted._id), reason: "removed" };
        emitToUser(req, currentUserId, "connectionRemoved", { ...payload, userId: otherUserId });
        emitToUser(req, otherUserId, "connectionRemoved", { ...payload, userId: currentUserId });
        await refreshPresence(req);
        return res.json({ success: true, message: "Connection removed" });
    } catch (error) {
        console.error("Remove connection error:", error);
        return res.status(500).json({ success: false, message: "Failed to remove connection" });
    }
};

const getConnections = async (req, res) => {
    try {
        const currentUserId = String(req.user.userId);
        const connections = await Connection.find({
            status: "accepted",
            $or: [{ requester: currentUserId }, { recipient: currentUserId }]
        }).sort({ updatedAt: -1 }).lean();
        const otherIds = connections.map((item) => String(item.requester) === currentUserId ? item.recipient : item.requester);
        const users = await User.find({ _id: { $in: otherIds } })
            .select("_id username profilePicture bio status lastSeen preferences.showOnlineStatus preferences.showLastSeen").lean();
        const userMap = new Map(users.map((user) => [String(user._id), user]));
        const result = connections.map((connection) => {
            const otherId = String(connection.requester) === currentUserId ? connection.recipient : connection.requester;
            const user = userMap.get(String(otherId));
            return user ? { ...formatUser(user, "connected"), connectionId: String(connection._id), connectedAt: connection.updatedAt } : null;
        }).filter(Boolean);
        return res.json({ success: true, connections: result });
    } catch (error) {
        console.error("Get connections error:", error);
        return res.status(500).json({ success: false, message: "Failed to load connections" });
    }
};

const getConnectionRequests = async (req, res) => {
    try {
        const currentUserId = String(req.user.userId);
        const records = await Connection.find({ status: "pending", $or: [{ requester: currentUserId }, { recipient: currentUserId }] })
            .sort({ createdAt: -1 }).lean();
        const ids = records.map((item) => String(item.requester) === currentUserId ? item.recipient : item.requester);
        const users = await User.find({ _id: { $in: ids } }).select("_id username profilePicture bio status lastSeen preferences.showOnlineStatus preferences.showLastSeen").lean();
        const userMap = new Map(users.map((user) => [String(user._id), user]));
        const incoming = [], outgoing = [];
        for (const record of records) {
            const isIncoming = String(record.recipient) === currentUserId;
            const otherId = isIncoming ? record.requester : record.recipient;
            const user = userMap.get(String(otherId));
            if (!user) continue;
            const item = { ...formatUser(user, isIncoming ? "request_received" : "request_sent"), connectionId: String(record._id), requestedAt: record.createdAt };
            (isIncoming ? incoming : outgoing).push(item);
        }
        return res.json({ success: true, incoming, outgoing, pendingCount: incoming.length });
    } catch (error) {
        console.error("Get connection requests error:", error);
        return res.status(500).json({ success: false, message: "Failed to load connection requests" });
    }
};

module.exports = { discoverUsers, sendRequest, acceptRequest, rejectRequest, removeConnection, getConnections, getConnectionRequests };
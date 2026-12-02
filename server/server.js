const dns = require("dns");

dns.setServers([
    "8.8.8.8",
    "8.8.4.4"
]);

require("dotenv").config();

const express = require("express");

const http = require("http");
const { Server } = require("socket.io");
const { authenticateAccessToken, verifyClaims, loadActiveIdentity } = require("./services/deviceSessions");

const cors = require("cors");

const { readRuntimeConfig } = require("./config/runtime");
const { connectDB, isDatabaseReady } = require("./config/db");

let config;
try {
    config = readRuntimeConfig(process.env);
} catch (error) {
    console.error("Configuration error:", error.message);
    process.exit(1);
}
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const messageRoutes = require("./routes/messageRoutes");
const connectionRoutes = require("./routes/connectionRoutes");

const app = express();
app.locals.runtime = config;
if (config.trustedProxies.length) app.set("trust proxy", config.trustedProxies);
const server = http.createServer(app);
const corsOptions = {
    origin: (origin, callback) => callback(null, config.isAllowedOrigin(origin))
};

const io = new Server(server, {
    cors: { ...corsOptions, methods: ["GET", "POST"] },
    allowRequest: (request, callback) => callback(null, config.isAllowedOrigin(request.headers.origin))
});

app.use((req, res, next) => {
    if (!config.isAllowedOrigin(req.headers.origin)) {
        return res.status(403).json({ success: false, message: "Origin not allowed" });
    }
    next();
});
app.use("/api/auth/web", cors({ ...corsOptions, credentials: true }));
app.use(cors({ ...corsOptions, exposedHeaders: ["WWW-Authenticate"] }));
app.use(express.json());

app.get("/health/live", (_req, res) => res.set("Cache-Control", "no-store").json({ status: "live" }));
app.get("/health/ready", (_req, res) => {
    const ready = isDatabaseReady();
    res.set("Cache-Control", "no-store").status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
});

app.get("/", (req, res) => {
    res.send("ChatNOVA Backend is Running!");
});

app.get("/api/test", (req, res) => {
    res.json({
        success: true,
        message: "Hello from ChatNOVA Backend!"
    });
});

app.use("/api/users", userRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/connections", connectionRoutes);

const onlineUsers = new Map();
const Message = require("./models/Message");
const User = require("./models/userModel");
const Connection = require("./models/Connection");

const hasAcceptedConnection = async (userA, userB) => {
    if (!userA || !userB || String(userA) === String(userB)) return false;
    const pairKey = Connection.makePairKey(userA, userB);
    return Boolean(await Connection.exists({ pairKey, status: "accepted" }));
};

const rejectSocketAction = (socket, message = "You must be connected to perform this action") => {
    socket.emit("actionRejected", { message });
};

// Keep a handshake visible to local revocation until its socket joins the session room.
const admittingSockets = new Set();
io.use(async (socket, next) => {
    const claims = verifyClaims(socket.handshake.auth?.token);
    if (!claims) return next(new Error("Invalid or expired socket token"));
    socket.data.identity = claims;
    const stopTracking = () => admittingSockets.delete(socket);
    admittingSockets.add(socket);
    socket.conn.once("close", stopTracking);
    try {
        const auth = await loadActiveIdentity(claims);
        if (!auth || socket.data.revoked || (auth.authVersion ?? 0) < (socket.data.minimumVersion ?? 0)) {
            stopTracking();
            socket.conn.off("close", stopTracking);
            return next(new Error("Invalid or expired socket token"));
        }
        socket.userId = auth.userId;
        next();
    } catch {
        stopTracking();
        socket.conn.off("close", stopTracking);
        next(new Error("Sign-in service temporarily unavailable"));
    }
});

io.on("connection", (socket) => {
    const identity = socket.data.identity;
    admittingSockets.delete(socket);
    if (socket.data.revoked || (identity.authVersion ?? 0) < (socket.data.minimumVersion ?? 0) || identity.expiresAt <= Date.now()) return socket.disconnect(true);
    if (identity.sessionId) socket.join("session:" + identity.sessionId);
    let expiryTimer;
    let renewTimer;
    function scheduleExpiry(expiry) {
        clearTimeout(expiryTimer);
        clearTimeout(renewTimer);
        const remaining = Math.max(0, expiry - Date.now());
        expiryTimer = setTimeout(() => {
            socket.disconnect(true);
        }, remaining);
        expiryTimer.unref();
        const lead = Math.min(60000, config.webAccessSeconds * 1000 / 3);
        if (identity.web && remaining > lead) {
            renewTimer = setTimeout(() => socket.emit("sessionRenewalDue"), remaining - lead);
            renewTimer.unref();
        }
    }
    scheduleExpiry(identity.expiresAt);
    socket.once("disconnect", () => { clearTimeout(expiryTimer); clearTimeout(renewTimer); });
    if (identity.web) {
        socket.on("renewSession", async (token) => {
            try {
                const auth = await authenticateAccessToken(token);
                if (!socket.connected || !auth?.web || auth.userId !== identity.userId ||
                    auth.sessionId !== identity.sessionId || auth.expiresAt <= identity.expiresAt) return;
                identity.expiresAt = auth.expiresAt;
                scheduleExpiry(auth.expiresAt);
            } catch {
                // The previous authenticated deadline still applies during a database outage.
            }
        });
    }

    console.log("Authenticated socket connected:", socket.id, "user:", socket.userId);
    socket.join(`user:${socket.userId}`);

    // Register the authenticated identity immediately; clients cannot choose this ID.
    (async () => {
        try {
            const userKey = String(socket.userId);
            if (!onlineUsers.has(userKey)) onlineUsers.set(userKey, new Set());
            onlineUsers.get(userKey).add(socket.id);
            await User.findByIdAndUpdate(userKey, { status: "online" });

            // Messages queued while this user was offline become delivered on reconnect.
            const pendingMessages = await Message.find({
                receiver: userKey,
                isDelivered: false
            }).select("_id sender");
            if (pendingMessages.length) {
                const deliveredAt = new Date();
                await Message.updateMany(
                    { _id: { $in: pendingMessages.map((item) => item._id) } },
                    { $set: { isDelivered: true, deliveredAt } }
                );
                const senderIds = [...new Set(pendingMessages.map((item) => String(item.sender)))];
                for (const senderId of senderIds) {
                    const senderSockets = onlineUsers.get(senderId);
                    if (!senderSockets) continue;
                    const messageIds = pendingMessages
                        .filter((item) => String(item.sender) === senderId)
                        .map((item) => String(item._id));
                    for (const senderSocketId of senderSockets) {
                        io.to(senderSocketId).emit("messagesDelivered", {
                            messageIds,
                            receiverId: userKey,
                            deliveredAt
                        });
                    }
                }
            }

            await sendOnlineUsers();
            await refreshPresenceForUser(userKey);
        } catch (error) {
            console.error("Socket presence registration error:", error);
        }
    })();

    // ------------------new--------------------------

    socket.on("typing", async ({ recipientId } = {}) => {
        try {
            if (!(await hasAcceptedConnection(socket.userId, recipientId))) return rejectSocketAction(socket);
            io.to(`user:${String(recipientId)}`).emit("user-typing", { senderId: socket.userId });
        } catch (error) { console.error("Typing authorization error:", error); }
    });

    socket.on("stop-typing", async ({ recipientId } = {}) => {
        try {
            if (!(await hasAcceptedConnection(socket.userId, recipientId))) return rejectSocketAction(socket);
            io.to(`user:${String(recipientId)}`).emit("user-stop-typing", { senderId: socket.userId });
        } catch (error) { console.error("Stop typing authorization error:", error); }
    });

    socket.on("toggleMessageReaction", async ({ messageId, emoji } = {}, acknowledge = () => { }) => {
        const allowedEmojis = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

        try {
            if (!messageId || !/^[a-fA-F0-9]{24}$/.test(String(messageId))) {
                return acknowledge({ success: false, message: "Invalid message" });
            }
            if (!allowedEmojis.includes(emoji)) {
                return acknowledge({ success: false, message: "Invalid reaction" });
            }

            const targetMessage = await Message.findById(messageId).select("sender receiver");
            if (!targetMessage) {
                return acknowledge({ success: false, message: "Message not found" });
            }

            const senderId = String(targetMessage.sender);
            const receiverId = String(targetMessage.receiver);
            const currentUserId = String(socket.userId);

            if (![senderId, receiverId].includes(currentUserId) ||
                !(await hasAcceptedConnection(senderId, receiverId))) {
                return acknowledge({ success: false, message: "Not authorized to react to this message" });
            }

            const existing = await Message.findOne({
                _id: messageId,
                "reactions.user": socket.userId
            }).select("reactions");

            const currentReaction = existing?.reactions?.find(
                (item) => String(item.user) === currentUserId
            );

            let updatedMessage;
            if (currentReaction?.emoji === emoji) {
                updatedMessage = await Message.findByIdAndUpdate(
                    messageId,
                    { $pull: { reactions: { user: socket.userId } } },
                    { returnDocument: "after" }
                ).select("_id reactions");
            } else if (currentReaction) {
                updatedMessage = await Message.findOneAndUpdate(
                    { _id: messageId, "reactions.user": socket.userId },
                    { $set: { "reactions.$.emoji": emoji } },
                    { returnDocument: "after" }
                ).select("_id reactions");
            } else {
                updatedMessage = await Message.findByIdAndUpdate(
                    messageId,
                    { $push: { reactions: { user: socket.userId, emoji } } },
                    { returnDocument: "after" }
                ).select("_id reactions");
            }

            const reactionData = {
                messageId: String(updatedMessage._id),
                reactions: updatedMessage.reactions.map((reaction) => ({
                    userId: String(reaction.user),
                    emoji: reaction.emoji
                }))
            };

            io.to(`user:${senderId}`).emit("messageReactionUpdated", reactionData);
            io.to(`user:${receiverId}`).emit("messageReactionUpdated", reactionData);
            acknowledge({ success: true, ...reactionData });
        } catch (error) {
            console.error("Message reaction error:", error);
            acknowledge({ success: false, message: "Could not update reaction" });
        }
    });

    socket.on("mark-messages-read", async ({ senderId } = {}) => {
        try {
            if (!(await hasAcceptedConnection(socket.userId, senderId))) return rejectSocketAction(socket);
            await Message.updateMany(
                { sender: senderId, receiver: socket.userId, isRead: false },
                { $set: { isRead: true } }
            );
            io.to(`user:${String(senderId)}`).emit("messages-read", { readerId: socket.userId });
        } catch (error) { console.error("Mark messages read socket error:", error); }
    });

    // -----------------------------------------------------
    socket.on("activeChat", async ({ userId } = {}) => {
        if (userId && !(await hasAcceptedConnection(socket.userId, userId))) {
            socket.activeChat = null;
            return rejectSocketAction(socket);
        }
        socket.activeChat = userId ? String(userId) : null;

        console.log(
            "Active chat:",
            socket.userId,
            "→",
            socket.activeChat
        );

    });

    // Identity is established by io.use() above. Ignore legacy userConnected events.

    socket.on("sendMessage", async (data) => {

        try {

            const { receiverId, message } = data;

            if (!socket.userId) {
                return;
            }

            if (!receiverId || !message?.trim()) {
                return;
            }

            const receiverIdString = String(receiverId);
            if (!(await hasAcceptedConnection(socket.userId, receiverIdString))) {
                return rejectSocketAction(socket, "Connect with this user before sending messages");
            }

            const receiverSocketIds = onlineUsers.get(receiverIdString);

            let isReceiverInChat = false;

            if (
                receiverSocketIds &&
                receiverSocketIds.size > 0
            ) {

                for (
                    const socketId
                    of receiverSocketIds
                ) {

                    const receiverSocket =
                        io.sockets.sockets.get(
                            socketId
                        );

                    if (
                        receiverSocket &&
                        String(
                            receiverSocket.activeChat
                        ) ===
                        String(socket.userId)
                    ) {

                        isReceiverInChat = true;
                        break;

                    }

                }

            }

            const newMessage =
                await Message.create({
                    sender: socket.userId,
                    receiver: receiverId,
                    message: message.trim(),
                    isRead: isReceiverInChat
                    
                });

            const messageData = {
                _id: newMessage._id,
                senderId: socket.userId,
                receiverId: receiverId,
                message: newMessage.message,
                isRead: newMessage.isRead,
                isDelivered: newMessage.isDelivered,
                deliveredAt: newMessage.deliveredAt,
                reactions: [],
                createdAt: newMessage.createdAt
            };

            // Send to sender
            socket.emit("messageSent", messageData);

            // Delivery acknowledgement: online receiver sockets have received the event.
            if (newMessage.isDelivered) {
                const senderSockets = onlineUsers.get(String(socket.userId));
                if (senderSockets) {
                    for (const socketId of senderSockets) {
                        io.to(socketId).emit("messageDelivered", {
                            messageId: String(newMessage._id),
                            receiverId: receiverIdString,
                            deliveredAt: newMessage.deliveredAt
                        });
                    }
                }
            }

            if (newMessage.isRead) {
                const senderSockets = onlineUsers.get(
                    String(socket.userId)
                );

                if (senderSockets) {
                    for (const socketId of senderSockets) {
                        io.to(socketId).emit("messages-read", {
                            readerId: receiverIdString
                        });
                    }
                }
            }

            // Send to ALL sockets of receiver
            if (
                receiverSocketIds &&
                receiverSocketIds.size > 0
            ) {

                for (
                    const socketId
                    of receiverSocketIds
                ) {

                    io.to(socketId).emit(
                        "receiveMessage",
                        messageData
                    );
                }

            } else {

                console.log(
                    "❌ Receiver is NOT online"
                );

            }

        } catch (error) {

            console.error(
                "Message save error:",
                error
            );

        }

    });

    // /----------------------------

    socket.on(
        "callUser",
        async ({
            receiverId,
            callType,
            offer
        } = {}) => {
            if (!(await hasAcceptedConnection(socket.userId, receiverId))) {
                return rejectSocketAction(socket, "Connect with this user before calling");
            }
            const callerId = socket.userId;
            const receiverSockets =
                onlineUsers.get(String(receiverId));

            console.log("📞 CALL REQUEST:", {
                receiverId: String(receiverId),
                callerId: String(callerId),
                callType,
                receiverSockets
            });

            if (!receiverSockets || receiverSockets.size === 0) {
                console.log(
                    "❌ Receiver socket not found:",
                    receiverId
                );
                return;
            }

            console.log(
                "📞 Sending incoming call to:",
                receiverSockets
            );

            for (const socketId of receiverSockets) {

                io.to(socketId).emit(
                    "incomingCall",
                    {
                        callerId: String(callerId),
                        callType,
                        offer
                    }
                );

            }
        }
    );

    socket.on("callAccepted", async ({ callerId, answer } = {}) => {
        if (!(await hasAcceptedConnection(socket.userId, callerId))) return rejectSocketAction(socket);
        io.to(`user:${String(callerId)}`).emit("callAnswered", { answer });
    });

    socket.on("endCall", async ({ targetUserId } = {}) => {
        if (!(await hasAcceptedConnection(socket.userId, targetUserId))) return rejectSocketAction(socket);
        io.to(`user:${String(targetUserId)}`).emit("callEnded");
    });

    socket.on("iceCandidate", async ({ targetUserId, candidate } = {}) => {
        if (!(await hasAcceptedConnection(socket.userId, targetUserId))) return rejectSocketAction(socket);
        io.to(`user:${String(targetUserId)}`).emit("iceCandidate", { candidate });
    });

    // -------restart offer--------restart answer---------

    socket.on("iceRestartOffer", async ({ targetUserId, offer } = {}) => {
        if (!(await hasAcceptedConnection(socket.userId, targetUserId))) return rejectSocketAction(socket);
        io.to(`user:${String(targetUserId)}`).emit("iceRestartOffer", { callerId: socket.userId, offer });
    });

    socket.on("iceRestartAnswer", async ({ targetUserId, answer } = {}) => {
        if (!(await hasAcceptedConnection(socket.userId, targetUserId))) return rejectSocketAction(socket);
        io.to(`user:${String(targetUserId)}`).emit("iceRestartAnswer", { answer });
    });

    // ----------------------------

    socket.on("hello", (message) => {

        console.log("Message from frontend:", message);

        socket.emit("helloResponse", "Hello from backend!");

    });

    socket.on("disconnect", async () => {

        try {

            const userId = socket.userId;

            if (!userId) {
                return;
            }

            const socketSet =
                onlineUsers.get(userId);

            if (!socketSet) {
                return;
            }

            socketSet.delete(socket.id);

            // User still has another active connection
            if (socketSet.size > 0) {

                console.log(
                    "User still online:",
                    userId
                );

                await sendOnlineUsers();

                return;
            }

            // No active sockets remaining
            onlineUsers.delete(userId);

            const lastSeen = new Date();
            await User.findByIdAndUpdate(
                userId,
                {
                    $set: { status: "offline", lastSeen }
                }
            );

            console.log(
                "User went offline:",
                userId
            );

            await sendOnlineUsers();
            await refreshPresenceForUser(userId);

        } catch (error) {

            console.error(
                "Disconnect error:",
                error
            );

        }

    });


});

const sendOnlineUsers = async () => {
    try {
        const onlineUserIds = [...onlineUsers.keys()];
        const visibleOnlineUsers = await User.find({
            _id: { $in: onlineUserIds },
            "preferences.showOnlineStatus": { $ne: false }
        }).select("_id username profilePicture bio").lean();
        const visibleById = new Map(visibleOnlineUsers.map((user) => [String(user._id), {
            userId: String(user._id), username: user.username, profilePicture: user.profilePicture || "",
            bio: user.bio || "", status: "online"
        }]));

        for (const [currentUserId, socketIds] of onlineUsers.entries()) {
            const accepted = await Connection.find({
                status: "accepted",
                $or: [{ requester: currentUserId }, { recipient: currentUserId }]
            }).select("requester recipient").lean();
            const connectedOnlineUsers = accepted.map((connection) =>
                String(connection.requester) === currentUserId ? String(connection.recipient) : String(connection.requester)
            ).map((id) => visibleById.get(id)).filter(Boolean);

            for (const socketId of socketIds) io.to(socketId).emit("onlineUsers", connectedOnlineUsers);
        }
    } catch (error) {
        console.error("Send online users error:", error);
    }
};

// Notify only accepted connections about a user's current presence and privacy-filtered last seen.
const refreshPresenceForUser = async (userId) => {
    try {
        const user = await User.findById(userId)
            .select("_id status bio lastSeen preferences.showOnlineStatus preferences.showLastSeen")
            .lean();
        if (!user) return;

        const connections = await Connection.find({
            status: "accepted",
            $or: [{ requester: userId }, { recipient: userId }]
        }).select("requester recipient").lean();

        const payload = {
            userId: String(user._id),
            status: user.preferences?.showOnlineStatus === false ? "offline" : (user.status || "offline"),
            bio: user.bio || "",
            lastSeen: user.preferences?.showLastSeen === false ? null : (user.lastSeen || null)
        };

        for (const connection of connections) {
            const otherUserId = String(connection.requester) === String(userId)
                ? connection.recipient
                : connection.requester;
            io.to(`user:${String(otherUserId)}`).emit("presenceUpdated", payload);
        }
    } catch (error) {
        console.error("Refresh user presence error:", error);
    }
};

// Expose refresh functions to authenticated controllers.
app.locals.io = io;
app.locals.disconnectSession = (id, remote = false) => {
    for (const pending of admittingSockets) {
        if (pending.data.identity.sessionId === id) pending.data.revoked = true;
    }
    const room = io.in("session:" + id);
    if (remote) room.emit("sessionRevoked");
    room.disconnectSockets(true);
};
app.locals.disconnectRecoveredAccount = (userId, version) => {
    const stale = socket => socket.data.identity?.userId === userId &&
        (socket.data.identity.authVersion ?? 0) < version;
    for (const pending of admittingSockets) {
        if (pending.data.identity?.userId === userId) {
            pending.data.minimumVersion = Math.max(pending.data.minimumVersion ?? 0, version);
        }
    }
    for (const id of onlineUsers.get(userId) || []) {
        const socket = io.sockets.sockets.get(id);
        if (socket && stale(socket)) {
            socket.emit("sessionRevoked");
            socket.disconnect(true);
        }
    }
};
app.locals.refreshOnlineUsers = sendOnlineUsers;
app.locals.refreshPresenceForUser = refreshPresenceForUser;
app.locals.disconnectUserSockets = async (userId) => {
    const userKey = String(userId);
    const socketIds = onlineUsers.get(userKey);

    if (socketIds) {
        // Remove the map entry first so disconnect handlers cannot mark a deleted user offline.
        onlineUsers.delete(userKey);
        for (const socketId of socketIds) {
            const userSocket = io.sockets.sockets.get(socketId);
            if (userSocket) {
                userSocket.userId = null;
                userSocket.disconnect(true);
            }
        }
    }

    await sendOnlineUsers();
};

// Each API process owns its socket map. Reconcile active users against the shared
// credential version so a reset serviced by a different node also closes old sockets.
async function reconcileRecoveredAccounts() {
    try {
        const ids = Array.from(onlineUsers.keys());
        for (let i = 0; i < ids.length; i += 250) {
            const users = await User.find({ _id: { $in: ids.slice(i, i + 250) }, authVersion: { $gt: 0 } })
                .select("authVersion").lean();
            for (const user of users) app.locals.disconnectRecoveredAccount(String(user._id), user.authVersion);
        }
    } catch {
        console.warn("Account recovery socket reconciliation will retry.");
    } finally { setTimeout(reconcileRecoveredAccounts, 5000).unref(); }
}

async function start() {
    await connectDB(config.mongoUri);
    require("./services/signupMail").startSignupMailer(config);
    require("./services/recovery").startRecoveryMail(config);
    reconcileRecoveredAccounts();
    server.listen(config.port, () => console.log(`Server listening on port ${config.port}`));
}

start().catch(() => {
    console.error("Startup failed. Check database connectivity and MONGO_URI.");
    process.exit(1);
});

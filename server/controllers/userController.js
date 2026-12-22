const User = require("../models/userModel");
const DeviceSession = require("../models/DeviceSession");
const { issueChallenge, verifyIdentity } = require("../services/googleIdentity");
const { allowed } = require("../middleware/signupQuota");
const { digest } = require("../services/emailCodes");
const cloudinary = require("../config/cloudinary");
const bcrypt = require("bcryptjs");
const Connection = require("../models/Connection");
const { validQuietHours } = require("../services/notificationSounds");

const getRelationMap = async (currentUserId, users) => {
    const ids = users.map((user) => user._id);
    if (!ids.length) return new Map();
    const records = await Connection.find({
        pairKey: { $in: ids.map((id) => Connection.makePairKey(currentUserId, id)) }
    }).select("requester recipient status pairKey").lean();
    return new Map(records.map((record) => {
        let relation = "none";
        if (record.status === "accepted") relation = "connected";
        else relation = String(record.requester) === String(currentUserId) ? "request_sent" : "request_received";
        return [record.pairKey, relation];
    }));
};

const formatUserListItem = (user, relation = "none") => ({
    userId: String(user._id),
    username: user.username,
    profilePicture: user.profilePicture || "",
    status: user.preferences?.showOnlineStatus === false ? "offline" : (user.status || "offline"),
    bio: user.bio || "",
    lastSeen: user.preferences?.showLastSeen === false ? null : (user.lastSeen || null),
    relation
});

const getUser = async (req, res) => {
    try {
        const currentUserId = req.user.userId;
        const users = await User.find({ _id: { $nin: await Connection.hiddenUserIds(currentUserId) } })
            .select("_id username profilePicture bio status lastSeen preferences.showOnlineStatus preferences.showLastSeen");
        const relationMap = await getRelationMap(currentUserId, users);
        return res.json({
            success: true,
            users: users.map((user) => formatUserListItem(user, relationMap.get(Connection.makePairKey(currentUserId, user._id)) || "none"))
        });
    } catch (error) {
        console.error("Get users error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch users" });
    }
};

const getMe = async (req, res) => {
    try {
        const user = await User.findById(req.user.userId)
            .select("_id username email profilePicture bio status lastSeen createdAt preferences password");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        return res.json({
            success: true,
            user: {
                id: String(user._id),
                hasPassword: Boolean(user.password),
                ...(req.user.web && req.app.locals.runtime.reviewers.has(String(user._id)) && { canReviewMessages: true }),
                username: user.username,
                email: user.email,
                profilePicture: user.profilePicture || "",
                bio: user.bio || "",
                status: user.status,
                lastSeen: user.lastSeen || null,
                createdAt: user.createdAt,
                preferences: user.preferences || { theme: "system", notificationSound: true, showOnlineStatus: true, showLastSeen: true }
            }
        });
    } catch (error) {
        console.error("Get current user error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch profile"
        });
    }
};


const updateMe = async (req, res) => {
    try {
        const body = req.body || {};
        const updates = {};

        if (Object.prototype.hasOwnProperty.call(body, "username")) {
            if (typeof body.username !== "string") {
                return res.status(400).json({ success: false, message: "Username must be a string" });
            }
            const username = body.username.trim();
            if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
                return res.status(400).json({
                    success: false,
                    message: "Username must be 3–20 characters and contain only letters, numbers, or underscores"
                });
            }
            const duplicateUser = await User.findOne({
                username: { $regex: `^${username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
                _id: { $ne: req.user.userId }
            }).select("_id");
            if (duplicateUser) {
                return res.status(409).json({ success: false, message: "This username is already taken" });
            }
            updates.username = username;
        }

        if (Object.prototype.hasOwnProperty.call(body, "bio")) {
            if (typeof body.bio !== "string") {
                return res.status(400).json({ success: false, message: "Bio must be a string" });
            }
            const bio = body.bio.trim();
            if (bio.length > 240) {
                return res.status(400).json({ success: false, message: "Bio must be 240 characters or fewer" });
            }
            // Old clients still have an independent social intro. A unified edit
            // replaces it and advances its revision to prevent stale writes.
            if (body.bioAudience !== undefined) {
                if (!["self", "everyone"].includes(body.bioAudience)) {
                    return res.status(400).json({ success: false, message: "Invalid bio visibility." });
                }
                updates["socialProfile.intro"] = body.bioAudience === "self" ? bio : "";
                updates["socialProfile.audience"] = "self";
            }
            updates.bio = body.bioAudience === "self" ? "" : bio;
        }

        if (req.file) {
            const buffer = req.file.buffer;
            const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
            const isPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
            const isWebp = buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
            if (!isJpeg && !isPng && !isWebp) {
                return res.status(400).json({ success: false, message: "The selected file is not a valid JPG, PNG, or WEBP image" });
            }

            const configured = process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET;
            if (!configured) {
                return res.status(503).json({ success: false, message: "Cloudinary is not configured. Add its credentials to server/.env." });
            }

            updates.profilePicture = await new Promise((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream({
                    folder: "chatnova/profile-pictures",
                    resource_type: "image",
                    transformation: [
                        { width: 512, height: 512, crop: "limit" },
                        { quality: "auto", fetch_format: "auto" }
                    ]
                }, (error, result) => error ? reject(error) : resolve(result.secure_url));
                stream.end(buffer);
            });
        }
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: "Provide a username or bio to update" });
        }

        const user = await User.findByIdAndUpdate(
            req.user.userId,
            { $set: updates, ...(Object.hasOwn(updates, "socialProfile.intro") &&
                { $inc: { "socialProfile.revision": 1 } }) },
            { returnDocument: "after", runValidators: true }
        ).select("_id username email profilePicture bio status lastSeen createdAt preferences");

        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        if (typeof req.app.locals.refreshOnlineUsers === "function") {
            await req.app.locals.refreshOnlineUsers();
        }
        if (typeof req.app.locals.refreshPresenceForUser === "function") {
            await req.app.locals.refreshPresenceForUser(user._id);
        }

        const { changed } = require("../services/contentChanged");
        changed(req, { author: user._id, audience: "everyone" }, "profile");
        if (Object.hasOwn(updates, "socialProfile.intro")) {
            changed(req, { author: user._id, audience: "everyone" }, "intro", true);
        }
        return res.json({
            success: true,
            message: "Profile updated successfully",
            user: {
                id: String(user._id),
                username: user.username,
                email: user.email,
                profilePicture: user.profilePicture || "",
                bio: user.bio || "",
                status: user.status,
                lastSeen: user.lastSeen || null,
                createdAt: user.createdAt,
                preferences: user.preferences
            }
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "This username is already taken" });
        }
        console.error("Update profile error:", error);
        return res.status(500).json({ success: false, message: "Failed to update profile" });
    }
};

const uploadProfilePicture = (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "Please choose an image to upload" });
    req.body = {};
    return updateMe(req, res);
};

const updateMySettings = async (req, res) => {
    try {
        const body = req.body || {};
        const updates = {};

        if (Object.prototype.hasOwnProperty.call(body, "theme")) {
            if (typeof body.theme !== "string" || !["light", "dark", "system"].includes(body.theme.trim())) {
                return res.status(400).json({ success: false, message: "Theme must be light, dark or system" });
            }
            updates["preferences.theme"] = body.theme.trim();
        }

        if (Object.prototype.hasOwnProperty.call(body, "notificationSound")) {
            if (typeof body.notificationSound !== "boolean") {
                return res.status(400).json({ success: false, message: "Notification sound must be a boolean" });
            }
            updates["preferences.notificationSound"] = body.notificationSound;
        }

        for (const key of ["messageSounds", "requestSounds"]) {
            if (!Object.hasOwn(body, key)) continue;
            if (typeof body[key] !== "boolean") return res.status(400).json({ message: "Choose a sound setting." });
            updates["preferences." + key] = body[key];
        }
        if (Object.hasOwn(body, "quietHours")) {
            if (!validQuietHours(body.quietHours)) {
                return res.status(400).json({ message: "Choose different start and end times and a valid time zone." });
            }
            const { enabled, start, end, timeZone } = body.quietHours;
            updates["preferences.quietHours"] = { enabled, start, end, timeZone };
        }

        if (Object.hasOwn(body, "notificationVolume")) {
            if (!["low", "medium", "high"].includes(body.notificationVolume)) {
                return res.status(400).json({ success: false, message: "Choose Low, Medium or High volume." });
            }
            updates["preferences.notificationVolume"] = body.notificationVolume;
        }
        if (Object.prototype.hasOwnProperty.call(body, "notificationSoundType")) {
            const allowedSounds = ["default", "softPop", "classic", "minimal", "digital"];
            if (typeof body.notificationSoundType !== "string" || !allowedSounds.includes(body.notificationSoundType.trim())) {
                return res.status(400).json({ success: false, message: "Invalid notification sound selection" });
            }
            updates["preferences.notificationSoundType"] = body.notificationSoundType.trim();
        }

        if (Object.prototype.hasOwnProperty.call(body, "showOnlineStatus")) {
            if (typeof body.showOnlineStatus !== "boolean") {
                return res.status(400).json({ success: false, message: "Show online status must be a boolean" });
            }
            updates["preferences.showOnlineStatus"] = body.showOnlineStatus;
        }

        if (Object.prototype.hasOwnProperty.call(body, "showLastSeen")) {
            if (typeof body.showLastSeen !== "boolean") {
                return res.status(400).json({ success: false, message: "Show last seen must be a boolean" });
            }
            updates["preferences.showLastSeen"] = body.showLastSeen;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: "No valid settings were provided" });
        }

        const user = await User.findByIdAndUpdate(
            req.user.userId,
            { $set: updates },
            { returnDocument: "after", runValidators: true }
        ).select("_id preferences");

        if (!user) return res.status(404).json({ success: false, message: "User not found" });

        if (Object.prototype.hasOwnProperty.call(updates, "preferences.showOnlineStatus") && typeof req.app.locals.refreshOnlineUsers === "function") {
            await req.app.locals.refreshOnlineUsers();
        }
        if ((Object.prototype.hasOwnProperty.call(updates, "preferences.showOnlineStatus") ||
            Object.prototype.hasOwnProperty.call(updates, "preferences.showLastSeen")) &&
            typeof req.app.locals.refreshPresenceForUser === "function") {
            await req.app.locals.refreshPresenceForUser(req.user.userId);
            require("../services/contentChanged").changed(req, { author: req.user.userId, audience: "everyone" }, "profile");
        }

        return res.json({
            success: true,
            message: "Settings updated successfully",
            preferences: user.preferences
        });
    } catch (error) {
        console.error("Update settings error:", error);
        return res.status(500).json({ success: false, message: "Failed to update settings" });
    }
};

const changeMyPassword = async (req, res) => {
    try {
        const { currentPassword, newPassword, confirmPassword, token } = req.body || {};

        if (typeof currentPassword !== "string" || typeof newPassword !== "string" || typeof confirmPassword !== "string") {
            return res.status(400).json({ success: false, message: "All password fields are required and must be text" });
        }

        if (!currentPassword || !newPassword || !confirmPassword) {
            return res.status(400).json({ success: false, message: "Please complete all password fields" });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({ success: false, message: "New password must be at least 8 characters long" });
        }

        // bcrypt only considers the first 72 UTF-8 bytes of a password.
        if (Buffer.byteLength(newPassword, "utf8") > 72) {
            return res.status(400).json({ success: false, message: "New password must not exceed 72 bytes" });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({ success: false, message: "New password and confirmation do not match" });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({ success: false, message: "New password must be different from your current password" });
        }

        const user = await User.findById(req.user.userId).select("+password");
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        if (!user.password) {
            return res.status(409).json({ success: false, message: "Use the email code in Settings to set your first password." });
        }
        const invalid = () => res.status(400).json({ message: "Verify your email with a fresh code before changing your password." });
        if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) return invalid();
        const verified = { _id: user._id, password: user.password, "passwordChange.digest": digest(token) };
        if (!await User.exists({ ...verified, "passwordChange.expiresAt": { $gt: new Date() } })) return invalid();
        if (!await allowed("change-current/" + user._id, 20)) {
            return res.status(429).json({ message: "Too many password attempts. Please try again later." });
        }
        const currentPasswordMatches = await bcrypt.compare(currentPassword, user.password);
        if (!currentPasswordMatches) {
            return res.status(401).json({ success: false, message: "Current password is incorrect" });
        }

        const password = await bcrypt.hash(newPassword, 12);
        const changed = await User.updateOne({ ...verified, "passwordChange.expiresAt": { $gt: new Date() } },
            { $set: { password }, $unset: { recovery: 1, passwordChange: 1 } });
        if (!changed.modifiedCount) return invalid();

        return res.status(200).json({ success: true, message: "Password changed successfully" });
    } catch (error) {
        console.error("Change password error:", error);
        return res.status(500).json({ success: false, message: "Unable to change password right now" });
    }
};

async function beginGoogleDeletion(req, res) {
    res.set("Cache-Control", "no-store");
    if (!process.env.GOOGLE_CLIENT_ID) return res.status(503).json({ message: "Google verification is unavailable." });
    if ((!req.user.web && !req.user.mobile) || !req.user.sessionId) return res.status(403).json({ message: "Sign in again to continue." });
    try {
        const eligible = await User.exists({ _id: req.user.userId, password: null, googleSubject: { $type: "string" } });
        if (!eligible) return res.status(403).json({ message: "Use your current password to confirm deletion." });
        if (!await allowed("google-delete/" + req.user.userId, 20)) {
            return res.status(429).json({ message: "Too many attempts. Try again later." });
        }
        return res.json(await issueChallenge("delete/" + req.user.sessionId));
    } catch {
        return res.status(503).json({ message: "Google verification is temporarily unavailable." });
    }
}

const deleteMyAccount = async (req, res) => {
    try {
        const { password, googleCredential } = req.body || {};
        const user = await User.findById(req.user.userId).select("+password +googleSubject");
        if (!user) {
            return res.status(404).json({ success: false, message: "User account was not found" });
        }

        if (user.password) {
            if (typeof password !== "string" || !password.trim()) {
                return res.status(400).json({ success: false, message: "Please enter your current password to delete the account" });
            }
            if (!await bcrypt.compare(password, user.password)) {
                return res.status(401).json({ success: false, message: "Password is incorrect. Account was not deleted." });
            }
        } else {
            if ((!req.user.web && !req.user.mobile) || !req.user.sessionId || !user.googleSubject || !googleCredential) {
                return res.status(403).json({ success: false, message: "Verify your Google account to confirm deletion." });
            }
            const identity = await verifyIdentity(googleCredential, "delete/" + req.user.sessionId);
            if (!identity?.authoritative || identity.sub !== user.googleSubject || identity.email !== user.email.toLowerCase()) {
                return res.status(403).json({ success: false, message: "Verify again using the Google account linked to this profile." });
            }
        }

        // Keep a snapshot so every counterpart can be notified after the account is removed.
        const relatedConnections = await Connection.find({
            $or: [{ requester: user._id }, { recipient: user._id }]
        }).select("_id requester recipient status").lean();

        // Remove chat history involving this account before removing the user record.
        const Message = require("../models/Message");
        await Message.deleteMany({
            $or: [
                { sender: user._id },
                { receiver: user._id }
            ]
        });

        // Delete pending requests and accepted connections before deleting the user.
        await Connection.deleteMany({ $or: [{ requester: user._id }, { recipient: user._id }] });
        await require("../models/UserReport").deleteMany({ $or: [{ reporter: user._id }, { target: user._id }] });
        await DeviceSession.deleteMany({ userId: user._id });
        await User.deleteOne({ _id: user._id });
        await require("../services/mediaAssets").enqueue({ $or: [{ owner: user._id }, { peer: user._id }] });
        await require("../models/NotificationMute").deleteMany({ $or: [{ recipient: user._id }, { actor: user._id }] });
        const Story = require("../models/Story");
        const storyIds = await Story.distinct("_id", { author: user._id });
        await require("../models/StoryView").deleteMany({
            $or: [{ viewer: user._id }, { story: { $in: storyIds } }]
        });
        await Story.deleteMany({ author: user._id });
        await require("../models/Post").deleteMany({ author: user._id });
        await require("../models/PostComment").deleteMany({ $or: [{ postOwner: user._id }, { sender: user._id }] });
        await require("../models/PostComment").updateMany({ mentionRecipients: user._id }, { $pull: { mentionRecipients: user._id } });
        await require("../models/PostSave").deleteMany({ $or: [{ author: user._id }, { viewer: user._id }] });
        await require("../models/PostLike").deleteMany({ $or: [{ author: user._id }, { actor: user._id }] });
        // Retain dormant social edges for one release, except on explicit account erasure.
        await User.db.collection("follows").deleteMany({ $or: [{ follower: user._id }, { target: user._id }] });
        await require("../models/ReviewAccess").deleteOne({ _id: user._id });
        const PrivateGroup = require("../models/PrivateGroup");
        // A group can also contain uploads belonging to other members.
        const ownedGroups = await PrivateGroup.distinct("_id", { owner: user._id });
        if (ownedGroups.length) await require("../services/mediaAssets").enqueue({ group: { $in: ownedGroups } });
        await PrivateGroup.deleteMany({ owner: user._id });
        await require("../models/GroupTextWindow").deleteMany({ user: user._id });
        await require("../models/GroupText").deleteMany({ $or: [{ owner: user._id }, { sender: user._id }] });
        await PrivateGroup.updateMany({ "seats.user": user._id }, { $pull: { seats: { user: user._id } } });
        await require("../models/MessageReport").deleteMany({ $or: [{ reporter: user._id }, { target: user._id }] });
        await require("../models/Notification").deleteMany({ $or: [{ recipient: user._id }, { actor: user._id }] });

        // Notify every affected user so Meet/Requests refresh and any open chat closes.
        const io = req.app.locals.io;
        const deletedUserId = String(user._id);
        if (io) {
            // Blocking edges are already removed. Use the original snapshot for exclusions.
            const excluded = relatedConnections.filter(row => row.status === "blocked")
                .map(row => "user:" + (String(row.requester) === deletedUserId ? row.recipient : row.requester));
            io.except(excluded).emit("contentChanged", { kind: "account", owner: deletedUserId, deleted: true });
            const notifiedUserIds = new Set();
            for (const connection of relatedConnections) {
                if (connection.status === "blocked") continue;
                const otherUserId = String(connection.requester) === deletedUserId
                    ? String(connection.recipient)
                    : String(connection.requester);
                if (!otherUserId || notifiedUserIds.has(otherUserId)) continue;
                notifiedUserIds.add(otherUserId);
                io.to(`user:${otherUserId}`).emit("connectionRemoved", {
                    connectionId: String(connection._id),
                    userId: deletedUserId,
                    reason: "account_deleted"
                });
                // Ensure an ongoing call is torn down even if the peer has no chat selected.
                req.app.locals.revokeCall(deletedUserId, otherUserId);
            }
        }

        // Disconnect every active socket for this user and refresh everyone's online list.
        if (typeof req.app.locals.disconnectUserSockets === "function") {
            await req.app.locals.disconnectUserSockets(String(user._id));
        } else if (typeof req.app.locals.refreshOnlineUsers === "function") {
            await req.app.locals.refreshOnlineUsers();
        }

        return res.status(200).json({
            success: true,
            message: "Your account and chat history have been deleted successfully"
        });
    } catch (error) {
        console.error("Delete account error:", error);
        return res.status(500).json({ success: false, message: "Unable to delete the account right now. Please try again." });
    }
};

const searchUsers = async (req, res) => {
    try {
        const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
        if (!q) return res.json({ success: true, users: [] });
        const currentUserId = req.user.userId;
        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const users = await User.find({
            _id: { $nin: await Connection.hiddenUserIds(currentUserId) },
            username: { $regex: escaped, $options: "i" }
        }).select("_id username profilePicture status preferences.showOnlineStatus").limit(20);
        const relationMap = await getRelationMap(currentUserId, users);
        return res.json({
            success: true,
            users: users.map((user) => formatUserListItem(user, relationMap.get(Connection.makePairKey(currentUserId, user._id)) || "none"))
        });
    } catch (error) {
        console.error("User search error:", error);
        return res.status(500).json({ success: false, message: "Failed to search users" });
    }
};

module.exports = {
    getUser,
    getMe,
    updateMe,
    uploadProfilePicture,
    updateMySettings,
    changeMyPassword,
    beginGoogleDeletion,
    deleteMyAccount,
    searchUsers
};

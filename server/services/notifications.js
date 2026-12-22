const { Types } = require("mongoose");
const Connection = require("../models/Connection");
const Mute = require("../models/NotificationMute");
const Notification = require("../models/Notification");
const User = require("../models/userModel");
const { sendPush } = require("./mobilePush");
const { quietNow } = require("./notificationSounds");

const SYSTEM_TYPES = new Set(["report_update", "security"]);

async function recordNotification({ io, recipient, actor = null, type, target = "", label = "" }) {
    try {
        if (!recipient || !Notification.TYPES.includes(type)) return null;
        const recipientId = String(recipient);
        const actorId = actor ? String(actor) : null;
        if (actorId && actorId === recipientId) return null;

        if (actorId && !SYSTEM_TYPES.has(type)) {
            const pairKey = Connection.makePairKey(actorId, recipientId);
            const [blocked, muted] = await Promise.all([
                Connection.exists({ pairKey, status: "blocked" }),
                Mute.exists({ actor: actorId, recipient: recipientId })
            ]);
            if (blocked || muted) return null;
        }

        const user = await User.findById(recipientId).select("preferences.quietHours").lean();
        if (!user) return null;

        const safeTarget = typeof target === "string" ? target.slice(0, 120) : String(target || "").slice(0, 120);
        const safeLabel = typeof label === "string" ? label.trim().slice(0, 120) : "";

        let doc;
        if (["like", "story_reaction"].includes(type) && actorId && safeTarget) {
            doc = await Notification.findOneAndUpdate(
                { recipient: new Types.ObjectId(recipientId), actor: new Types.ObjectId(actorId), type, target: safeTarget },
                { $set: { read: false, createdAt: new Date(), label: safeLabel } },
                { upsert: true, returnDocument: "after" }
            ).lean();
        } else {
            doc = await Notification.create({
                recipient: new Types.ObjectId(recipientId),
                actor: actorId ? new Types.ObjectId(actorId) : null,
                type,
                target: safeTarget,
                label: safeLabel,
                read: false,
                createdAt: new Date()
            });
        }

        const quiet = quietNow(user.preferences?.quietHours, new Date());
        io?.to("user:" + recipientId).emit("contentChanged", { kind: "activity", quiet });
        if (!quiet && type !== "security") void sendPush(recipientId, type);
        return doc;
    } catch {
        // Notifications are best-effort and must never fail primary actions.
        return null;
    }
}

async function removeNotification({ io, recipient, actor, type, target }) {
    try {
        const filter = {};
        if (recipient) filter.recipient = new Types.ObjectId(String(recipient));
        if (actor) filter.actor = new Types.ObjectId(String(actor));
        if (type) filter.type = type;
        if (target !== undefined) filter.target = String(target);
        if (!Object.keys(filter).length) return;
        const result = await Notification.deleteMany(filter);
        if (result.deletedCount && recipient) {
            io?.to("user:" + String(recipient)).emit("contentChanged", { kind: "activity" });
        }
    } catch {
        // Best-effort cleanup.
    }
}

module.exports = { recordNotification, removeNotification };

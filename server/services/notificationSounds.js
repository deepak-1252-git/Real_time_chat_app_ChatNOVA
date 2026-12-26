const { sendPush, pushEnabled } = require("./mobilePush");
const Connection = require("../models/Connection");
const Mute = require("../models/NotificationMute");
const User = require("../models/userModel");

const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function validQuietHours(value) {
    if (!value || typeof value.enabled !== "boolean" || typeof value.start !== "string" ||
        typeof value.end !== "string" || !clockTime.test(value.start) || !clockTime.test(value.end) ||
        value.start === value.end || typeof value.timeZone !== "string" || value.timeZone.length > 80 ||
        !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(value.timeZone)) return false;
    try {
        new Intl.DateTimeFormat("en-GB", { timeZone: value.timeZone });
        return true;
    } catch { return false; }
}

function quietNow(hours, date) {
    if (!hours?.enabled) return false;
    const local = new Intl.DateTimeFormat("en-GB", { timeZone: hours.timeZone,
        hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
    return hours.start < hours.end ? local >= hours.start && local < hours.end
        : local >= hours.start || local < hours.end;
}

async function emitAlertTone(io, kind, actor, recipient, connectionId) {
    const room = "user:" + recipient;
    const online = io?.sockets.adapter.rooms.has(room);
    if (!online && !(kind === "message" && pushEnabled())) return;
    try {
        const [user, muted] = await Promise.all([
            User.findById(recipient).select("preferences").lean(),
            Mute.exists({ actor, recipient })
        ]);
        if (!user || muted) return;
        const prefs = user.preferences || {};
        if (quietNow(prefs.quietHours, new Date())) return;
        const playSound = online && prefs.notificationSound !== false &&
            prefs[kind === "message" ? "messageSounds" : "requestSounds"] !== false;
        if (!playSound && !(kind === "message" && pushEnabled())) return;
        const pairKey = Connection.makePairKey(actor, recipient);
        const allowed = kind === "message" ? { pairKey, status: "accepted" } :
            { _id: connectionId, pairKey, requester: actor, recipient, status: "pending" };
        if (!await Connection.exists(allowed)) return;
        if (kind === "message") void sendPush(recipient, "message", actor);
        if (playSound) io.to(room).emit("notificationTone", { kind, actor: String(actor), tone: prefs.notificationSoundType || "default" });
    } catch {
        // A sound is best-effort. Message delivery and request persistence are independent.
        console.warn("Could not check notification sound preferences.");
    }
}

// A browser may ring without a Firebase token. Apply the same caller and
// schedule restrictions before allowing a sound on this user's web sockets.
async function canRingWeb(recipient, actor) {
    const [user, muted] = await Promise.all([
        User.findById(recipient).select("preferences.notificationSound preferences.quietHours").lean(),
        Mute.exists({ recipient, actor })
    ]);
    return Boolean(user && !muted && user.preferences?.notificationSound !== false &&
        !quietNow(user.preferences?.quietHours, new Date()));
}

module.exports = { validQuietHours, quietNow, emitAlertTone, canRingWeb };

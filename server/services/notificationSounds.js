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
    if (!io?.sockets.adapter.rooms.has(room)) return;
    try {
        const [user, muted] = await Promise.all([
            User.findById(recipient).select("preferences").lean(),
            Mute.exists({ actor, recipient })
        ]);
        if (!user || muted) return;
        const prefs = user.preferences || {};
        if (prefs.notificationSound === false || prefs[kind === "message" ? "messageSounds" : "requestSounds"] === false ||
            quietNow(prefs.quietHours, new Date())) return;
        const pairKey = Connection.makePairKey(actor, recipient);
        const allowed = kind === "message" ? { pairKey, status: "accepted" } :
            { _id: connectionId, pairKey, requester: actor, recipient, status: "pending" };
        if (!await Connection.exists(allowed)) return;
        io.to(room).emit("notificationTone", { kind, actor: String(actor), tone: prefs.notificationSoundType || "default" });
    } catch {
        // A sound is best-effort. Message delivery and request persistence are independent.
        console.warn("Could not check notification sound preferences.");
    }
}

module.exports = { validQuietHours, quietNow, emitAlertTone };

const { GoogleAuth } = require("google-auth-library");
const DeviceSession = require("../models/DeviceSession");
const User = require("../models/userModel");

const { checkConfig, errorCode } = require("./pushConfig");
const configuration = checkConfig(process.env);
const pushEnabled = () => configuration === "READY" || configuration === "ADC";
if (pushEnabled()) {
    console.info("Android push configuration:", configuration);
} else if (process.env.FCM_PROJECT_ID || process.env.RENDER === "true") {
    console.warn("Android push configuration:", configuration);
}
let auth;

const alerts = new Map([
    ["message", ["messages", "inbox", "You have a new message."]],
    ["group", ["messages", "group", "New group message."]],
    ["connection_request", ["requests", "requests", "New connection request."]],
    ["group_add", ["requests", "requests", "New group invitation."]],
    ["missed_call", ["calls", "activity", "Missed call."]],
    ["activity", ["activity", "activity", "You have new activity."]]
]);

// Only opaque account / thread IDs and fixed labels leave the service.
// Do not forward message bodies, call links, profile data or user-defined labels.
function payload(token, kind, recipient, target, activityV2 = true) {
    const [channel, screen, body] = alerts.get(kind) || alerts.get("activity");
    // Older installations only have the original low-importance activity channel.
    const channelId = channel === "activity" && activityV2 ? "activity_v2" : channel;
    const data = { screen };
    const id = /^[a-f0-9]{24}$/;
    if (id.test(String(recipient))) data.account = String(recipient);
    if (channel === "messages" && id.test(String(target))) data.target = String(target);
    return { message: {
        token, data,
        notification: { title: "ChatNOVA", body },
        android: {
            priority: channel === "activity" ? "normal" : "high", ttl: channel === "messages" ? require("../config/chatRetention").seconds + "s" : "300s",
            notification: { channel_id: channelId, tag: screen + (data.target ? "-" + data.target : ""),
                ...(channelId !== "activity" && { default_sound: true }) }
        }
    } };
}

// Wake-ups contain only the opaque call ID and routing metadata. An offer
// can only be retrieved on the recipient's authenticated signalling socket.
function callPayload(token, account, call, ended, now = Date.now()) {
    const remaining = Math.ceil((call.expiresAt - now) / 1000);
    if (!ended && (remaining < 1 || remaining > 45)) return null;
    return { message: {
        token, data: {
            event: ended ? "ring_end_v1" : "ring_v1", account: String(account),
            callId: call.id, media: call.callType, expiresAt: String(call.expiresAt)
        },
        android: { priority: "high", ttl: ended ? "45s" : remaining + "s" }
    } };
}

// Keep ordinary delivery logs bounded and independent of user IDs, tokens and content.
const lastReport = new Map();
function report(kind, status) {
    const label = alerts.has(kind) || ["ring", "ring_end"].includes(kind) ? kind : "activity";
    const key = label + "/" + status;
    const now = Date.now();
    if (now - (lastReport.get(key) ?? -Infinity) < 30000) return;
    lastReport.set(key, now);
    console.info("Android push:", label, status);
}

async function deliver({ _id, pushToken }, data, kind) {
    try {
        auth ??= new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
        const client = await auth.getClient();
        const url = "https://fcm.googleapis.com/v1/projects/" + process.env.FCM_PROJECT_ID + "/messages:send";
        await client.request({ method: "POST", url, data, timeout: 8000 });
        report(kind, "ACCEPTED");
        return "ACCEPTED";
    } catch (error) {
        // Provider errors can contain credentials and device tokens. Never log them.
        const code = errorCode(error);
        console.warn("Android FCM:", code);
        if (code === "UNREGISTERED") {
            await DeviceSession.updateOne({ _id, pushToken }, { $unset: { pushToken: 1, activityV2: 1, callAlerts: 1 } });
        }
        return code;
    }
}

async function sendCallPush(call, ended = false, notifyForeground) {
    return sendPush(call.peer, null, null, { call, ended, notifyForeground });
}

async function sendPush(recipient, kind, target, ring) {
    if (!pushEnabled()) return;
    const label = ring ? (ring.ended ? "ring_end" : "ring") : kind;
    try {
        const user = await User.findById(recipient).select("authVersion preferences.quietHours").lean();
        if (!user) return;
        if (ring && !ring.ended) {
            const { quietNow } = require("./notificationSounds");
            if (quietNow(user.preferences?.quietHours, new Date()) ||
                await require("../models/NotificationMute").exists({ recipient, actor: ring.call.caller })) return;
        }
        const sessions = await DeviceSession.find({ ...(ring && { callAlerts: true }), userId: recipient, authVersion: user.authVersion ?? 0,
            mobile: true, revokedAt: null, expiresAt: { $gt: new Date() }, pushToken: { $type: "string" }
        }).select("_id +pushToken activityV2").lean();
        if (!sessions.length) return report(label, "NO_DEVICE");
        await Promise.all(sessions.map(async session => {
            const id = String(session._id);
            if (ring && !ring.ended && (ring.call.closed || ring.call.winner || ring.call.notified.has(id))) return;
            if (ring?.ended && !ring.call.notified.has(id)) return;
            const data = ring ? callPayload(session.pushToken, recipient, ring.call, ring.ended) :
                payload(session.pushToken, kind, recipient, target, session.activityV2 === true);
            if (!data) return;
            if (ring && !ring.ended) {
                ring.call.notified.add(id);
                // Only this opted-in session gets the local signal. Never send a token to a socket.
                // Android de-duplicates both transports by account and call ID.
                try { ring.notifyForeground?.(id, data.message.data); }
                catch { report("ring", "SOCKET_UNAVAILABLE"); }
            }
            await deliver(session, data, label);
        }));
    } catch (error) {
        console.warn("Android FCM:", errorCode(error));
    }
}

module.exports = { sendPush, pushEnabled, payload, sendCallPush, callPayload };

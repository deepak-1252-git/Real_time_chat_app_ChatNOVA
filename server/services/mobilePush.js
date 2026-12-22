const { GoogleAuth } = require("google-auth-library");
const DeviceSession = require("../models/DeviceSession");
const User = require("../models/userModel");

const pushEnabled = () => Boolean(process.env.FCM_PROJECT_ID);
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
function payload(token, kind, recipient, target) {
    const [channel, screen, body] = alerts.get(kind) || alerts.get("activity");
    const data = { screen };
    const id = /^[a-f0-9]{24}$/;
    if (id.test(String(recipient))) data.account = String(recipient);
    if (channel === "messages" && id.test(String(target))) data.target = String(target);
    return { message: {
        token, data,
        notification: { title: "ChatNOVA", body },
        android: {
            priority: channel === "activity" ? "normal" : "high", ttl: "300s",
            notification: { channel_id: channel, tag: channel + (data.target ? "-" + data.target : ""),
                ...(channel !== "activity" && { default_sound: true }) }
        }
    } };
}

async function sendPush(recipient, kind, target) {
    if (!pushEnabled()) return;
    try {
        const user = await User.findById(recipient).select("authVersion").lean();
        if (!user) return;
        const sessions = await DeviceSession.find({ userId: recipient, authVersion: user.authVersion ?? 0,
            mobile: true, revokedAt: null, expiresAt: { $gt: new Date() }, pushToken: { $type: "string" }
        }).select("_id +pushToken").lean();
        if (!sessions.length) return;
        auth ??= new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
        const client = await auth.getClient();
        const url = "https://fcm.googleapis.com/v1/projects/" + process.env.FCM_PROJECT_ID + "/messages:send";
        await Promise.all(sessions.map(async ({ _id, pushToken }) => {
            try {
                await client.request({ method: "POST", url, data: payload(pushToken, kind, recipient, target), timeout: 8000 });
            } catch (error) {
                if (error.response?.data?.error?.details?.some(item => item.errorCode === "UNREGISTERED")) {
                    await DeviceSession.updateOne({ _id, pushToken }, { $unset: { pushToken: 1 } });
                } else console.warn("Android notification delivery failed.");
            }
        }));
    } catch {
        // Provider errors can contain credentials and device tokens. Never log them.
        console.warn("Android notification service unavailable.");
    }
}

module.exports = { sendPush, pushEnabled, payload };

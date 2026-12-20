const { GoogleAuth } = require("google-auth-library");
const DeviceSession = require("../models/DeviceSession");
const User = require("../models/userModel");

const pushEnabled = () => Boolean(process.env.FCM_PROJECT_ID);
let auth;

function payload(token, kind) {
    const message = kind === "message";
    return { message: {
        token,
        notification: { title: "ChatNOVA", body: message ? "You have a new message." : "You have new activity." },
        data: { screen: message ? "inbox" : "activity" },
        android: { priority: "high", ttl: "300s", notification: { tag: message ? "inbox" : "activity" } }
    } };
}

async function sendPush(recipient, kind) {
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
                await client.request({ method: "POST", url, data: payload(pushToken, kind), timeout: 8000 });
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

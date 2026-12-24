// Run on the API host. No registration token, database or real user is needed.
require("dotenv").config({ quiet: true });
const { GoogleAuth } = require("google-auth-library");
const { checkConfig, errorCode } = require("../services/pushConfig");
async function main() {
    const state = checkConfig(process.env);
    if (state !== "READY" && state !== "ADC") {
        console.error("FCM configuration:", state);
        process.exitCode = 1;
        return;
    }
    if (!process.argv.includes("--online")) {
        console.log("FCM local settings:", state, "(provider access not tested)");
        return;
    }
    const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
    const client = await auth.getClient();
    await client.request({
        method: "POST", timeout: 10000,
        url: "https://fcm.googleapis.com/v1/projects/" + process.env.FCM_PROJECT_ID + "/messages:send",
        data: { validate_only: true, message: { topic: "chatnova-config-check", data: { check: "1" } } }
    });
    console.log("FCM validation passed. No notification was sent.");
}
main().catch(err => { console.error("FCM validation failed:", errorCode(err)); process.exitCode = 1; });

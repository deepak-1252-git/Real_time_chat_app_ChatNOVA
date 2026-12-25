import { PushNotifications } from "@capacitor/push-notifications";
import { destination, retryPush } from "./pushPolicy";
import { callMedia } from "./callMedia";
import { setPushState, getPushState } from "./pushState";
export { subscribePush, getPushState } from "./pushState";
import { nativeSession } from "./bridge";
import { authFetch } from "../auth/webSession";

const blocked = "chatnova.android.alertsBlocked";
export const promptKey = "chatnova.android.seenNotifExplainer";
const key = "chatnova.android.pushOwner";
const endpoint = (import.meta.env.VITE_API_URL || "") + "/api/auth/mobile/push";
const androidHeaders = { "X-ChatNOVA-Android": "1" };
let owner = null;
let timeout;
let generation = 0;
let retryAfterSettings = false;
let optedIn = false;

function show(next) {
    clearTimeout(timeout);
    setPushState(next);
}

async function save(token) {
    if (!owner || (getPushState() !== "registering" && getPushState() !== "enabled")) return;
    const current = generation;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await authFetch(endpoint, {
            method: "PUT", headers: { ...androidHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ token, activityChannel: "activity_v2", calls: "ring_v1" }),
            signal: controller.signal
        });
        if (current !== generation) return;
        if (response.status === 503) return show("server");
        if (!response.ok) throw new Error();
        localStorage.setItem(key, owner);
        show("enabled");
    } catch {
        if (current === generation) show("failed");
    } finally {
        clearTimeout(deadline);
    }
}

export async function openAlertSettings() {
    if (!owner || getPushState() !== "blocked") return;
    retryAfterSettings = true;
    try {
        await callMedia.settings();
    } catch {
        retryAfterSettings = false;
    }
}

export async function enablePush(prompt = true) {
    if (!owner || getPushState() === "registering" || getPushState() === "removing") return;
    if (prompt) optedIn = true;
    const current = generation;
    show("registering");
    try {
        let permission = await PushNotifications.checkPermissions();
        if (current !== generation) return;
        if (prompt && permission.receive !== "granted") permission = await PushNotifications.requestPermissions();
        if (current !== generation) return;
        const config = await nativeSession.settings();
        if (current !== generation) return;
        if (permission.receive !== "granted" || config.alertsAllowed === false) {
            localStorage.setItem(blocked, "1");
            return show("blocked");
        }
        localStorage.removeItem(blocked);
        timeout = setTimeout(() => show("failed"), 25000);
        await PushNotifications.register();
    } catch {
        if (current === generation) show("failed");
    }
}

export async function disablePush() {
    const current = ++generation;
    optedIn = false;
    retryAfterSettings = false;
    show("removing");
    try {
        const result = await authFetch(endpoint, { method: "DELETE", headers: androidHeaders });
        if (current !== generation) return;
        if (!result.ok) throw new Error();
        localStorage.removeItem(key);
        show("disabled");
        await callMedia.clearRinging?.().catch(() => {});
        await PushNotifications.removeAllDeliveredNotifications().catch(() => {});
        await PushNotifications.unregister().catch(() => {});
    } catch {
        if (current === generation) show("remove-failed");
    }
}

export function watchPush(userId, navigate) {
    const session = ++generation;
    owner = userId;
    optedIn = localStorage.getItem(key) === userId;
    show("checking");
    const handles = [];
    async function init() {
        const config = await nativeSession.settings();
        if (session !== generation) return;
        if (!config.push) return show("unavailable");
        handles.push(
            PushNotifications.addListener("registration", data => { if (owner === userId) void save(data.value); }),
            PushNotifications.addListener("registrationError", () => { if (owner === userId && getPushState() === "registering") show("failed"); }),
            PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
                if (owner !== userId || localStorage.getItem(key) !== userId) return;
                const route = destination(notification.data, userId);
                if (route) navigate(...route);
            })
        );
        await Promise.all(handles);
        if (session !== generation) return;
        if (config.alertsAllowed === true) localStorage.removeItem(blocked);
        if (localStorage.getItem(blocked)) show("blocked");
        else if (localStorage.getItem(key) === userId) await enablePush(false);
        else show("disabled");
    }
    function resume() {
        if (owner !== userId) return;
        const retry = retryAfterSettings || optedIn;
        retryAfterSettings = false;
        if (retryPush(getPushState(), retry)) void enablePush(false);
    }
    window.addEventListener("chatnova-resume", resume);
    window.addEventListener("online", resume);
    init().catch(() => { if (session === generation) show("failed"); });
    return () => {
        window.removeEventListener("chatnova-resume", resume);
        window.removeEventListener("online", resume);
        optedIn = false;
        generation++;
        owner = null;
        retryAfterSettings = false;
        show("checking");
        handles.forEach(handle => handle.then(listener => listener.remove()).catch(() => {}));
    };
}

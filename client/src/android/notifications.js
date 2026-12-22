import { PushNotifications } from "@capacitor/push-notifications";
import { nativeSession } from "./bridge";
import { authFetch } from "../auth/webSession";

const blocked = "chatnova.android.alertsBlocked";
export const promptKey = "chatnova.android.seenNotifExplainer";
const key = "chatnova.android.pushOwner";
const endpoint = (import.meta.env.VITE_API_URL || "") + "/api/auth/mobile/push";
const androidHeaders = { "X-ChatNOVA-Android": "1" };
const listeners = new Set();
let owner = null;
let state = "checking";
let timeout;
let generation = 0;
let retryAfterSettings = false;

export const getPushState = () => state;
export function subscribePush(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
function show(next) {
    clearTimeout(timeout);
    state = next;
    listeners.forEach(listener => listener());
}

async function save(token) {
    if (!owner || (state !== "registering" && state !== "enabled")) return;
    const current = generation;
    try {
        const response = await authFetch(endpoint, {
            method: "PUT", headers: { ...androidHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ token })
        });
        if (current !== generation) return;
        if (response.status === 503) return show("server");
        if (!response.ok) throw new Error();
        localStorage.setItem(key, owner);
        show("enabled");
    } catch {
        if (current === generation) show("failed");
    }
}

export async function openAlertSettings() {
    if (!owner || state !== "blocked") return;
    retryAfterSettings = true;
    try {
        const { callMedia } = await import("./callMedia");
        await callMedia.settings();
    } catch {
        retryAfterSettings = false;
    }
}

export async function enablePush(prompt = true) {
    if (!owner || state === "registering" || state === "removing") return;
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
    show("removing");
    try {
        const result = await authFetch(endpoint, { method: "DELETE", headers: androidHeaders });
        if (current !== generation) return;
        if (!result.ok) throw new Error();
        localStorage.removeItem(key);
        show("disabled");
        await PushNotifications.removeAllDeliveredNotifications().catch(() => {});
        await PushNotifications.unregister().catch(() => {});
    } catch {
        if (current === generation) show("remove-failed");
    }
}

export function watchPush(userId, navigate) {
    const session = ++generation;
    owner = userId;
    show("checking");
    const handles = [];
    async function init() {
        const config = await nativeSession.settings();
        if (session !== generation) return;
        if (!config.push) return show("unavailable");
        handles.push(
            PushNotifications.addListener("registration", data => { if (owner === userId) void save(data.value); }),
            PushNotifications.addListener("registrationError", () => { if (owner === userId && state === "registering") show("failed"); }),
            PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
                if (owner !== userId || localStorage.getItem(key) !== userId) return;
                const { account, screen, target } = notification.data || {};
                if (account && account !== userId) return;
                // Untrusted notification extras can select only an internal view.
                const valid = typeof target === "string" && /^[a-f0-9]{24}$/.test(target);
                if (screen === "inbox" && valid) navigate("/chat", { state: { chatPeer: target } });
                else if (screen === "group" && valid) navigate("/chat?group=" + target);
                else if (screen === "requests") navigate("/chat", { state: { requests: true } });
                else navigate(screen === "activity" ? "/chat?view=activity" : "/chat");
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
        const retry = retryAfterSettings || localStorage.getItem(key) === userId;
        retryAfterSettings = false;
        if (retry && ["blocked", "failed", "server"].includes(state)) void enablePush(false);
    }
    window.addEventListener("chatnova-resume", resume);
    init().catch(() => { if (session === generation) show("failed"); });
    return () => {
        window.removeEventListener("chatnova-resume", resume);
        generation++;
        owner = null;
        retryAfterSettings = false;
        show("checking");
        handles.forEach(handle => handle.then(listener => listener.remove()).catch(() => {}));
    };
}

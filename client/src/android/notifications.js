import { App } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import { nativeSession } from "./bridge";
import { authFetch } from "../auth/webSession";

const key = "chatnova.android.pushOwner";
const endpoint = (import.meta.env.VITE_API_URL || "") + "/api/auth/mobile/push";
const androidHeaders = { "X-ChatNOVA-Android": "1" };
const listeners = new Set();
let owner = null;
let state = "checking";
let timeout;
let generation = 0;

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
        if (!response.ok) throw new Error();
        localStorage.setItem(key, owner);
        show("enabled");
    } catch {
        if (current === generation) show("failed");
    }
}

export async function enablePush(prompt = true) {
    if (!owner || state === "registering" || state === "removing") return;
    const current = generation;
    show("registering");
    try {
        const permission = prompt ? await PushNotifications.requestPermissions() : await PushNotifications.checkPermissions();
        if (current !== generation) return;
        if (permission.receive !== "granted") return show("blocked");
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
                // Only the two internal destinations are allowed, never a URL from a push.
                navigate(notification.data?.screen === "activity" ? "/chat?view=activity" : "/chat");
            }),
            App.addListener("appStateChange", ({ isActive }) => {
                if (isActive && owner === userId && localStorage.getItem(key) === userId && state !== "removing") {
                    void enablePush(false);
                }
            })
        );
        await Promise.all(handles);
        if (session !== generation) return;
        if (localStorage.getItem(key) === userId) await enablePush(false);
        else show("disabled");
    }
    init().catch(() => { if (session === generation) show("failed"); });
    return () => {
        generation++;
        owner = null;
        clearTimeout(timeout);
        handles.forEach(handle => handle.then(listener => listener.remove()).catch(() => {}));
    };
}

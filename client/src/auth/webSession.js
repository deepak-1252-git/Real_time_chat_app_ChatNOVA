import { android, androidRequest, nativeSession } from "../android/bridge";
import { clearSessionCache, phoneCache } from "../cache/client";
import { postLoginPath } from "./postLinks";
import { clearOutboxStorage } from "./outboxStorage";
// Only the profile, a cross-tab change marker and pre-upgrade tokens use localStorage.
const api = import.meta.env.VITE_API_URL || "";
const sessionApi = import.meta.env.VITE_WEB_SESSION_PROXY === "true" ? "" : api;
const marker = "chatnova.sessionChange";
let access = null;
let pending = null;
let ended = false;

function withSessionLock(action) {
    return navigator.locks ? navigator.locks.request("chatnova-web-session", action) : action();
}

function sessionRequest(action, body, signal) {
    if (android) return androidRequest(action, body);
    return fetch(`${sessionApi}/api/auth/web/${action}`, {
        method: "POST", credentials: "include", cache: "no-store", signal,
        headers: { "X-ChatNOVA-Web": "1", "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
    });
}

function keepAccess(data) {
    access = { token: data.token, userId: String(data.userId), until: Date.now() + data.expiresInMs };
    ended = false;
    return access;
}

function clearLocal() {
    if (android) {
        localStorage.removeItem("chatnova.android.pushOwner");
        void nativeSession.clear().catch(() => {});
    }
    clearSessionCache();
    clearOutboxStorage();
    access = null;
    ended = true;
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    window.dispatchEvent(new Event("chatnova:signed-out"));
}

function publish(action) {
    localStorage.setItem(marker, action + ":" + crypto.getRandomValues(new Uint32Array(4)).join("-"));
}

export function accountDeleted() {
    clearLocal();
    publish("logout");
}

export function remoteSignOutHandler() {
    const initialMarker = localStorage.getItem(marker);
    const legacy = android ? null : localStorage.getItem("token");
    return () => {
        if (initialMarker !== localStorage.getItem(marker) || (!android && legacy !== localStorage.getItem("token"))) return;
        clearLocal();
        publish("remote-logout");
        // Leaving the document also releases active calls and outstanding media requests.
        window.location.replace(postLoginPath(window.location.pathname, true, window.location.search));
    };
}

window.addEventListener("storage", (event) => {
    if (event.key === marker) {
        clearSessionCache();
        clearOutboxStorage();
        access = null;
        // A reset can finish in another tab of the browser whose old chat was disconnected.
        if (event.newValue?.startsWith("remote-logout:") && ["/forgot-password", "/reset-password"].includes(window.location.pathname)) return;
        const target = postLoginPath(window.location.pathname, event.newValue?.startsWith("remote-logout:"), window.location.search);
        window.location.replace(event.newValue?.startsWith("login:") ? "/chat" : target);
    }
});

export const signIn = (email, password, rememberMe) => openSession("login", { email, password, rememberMe });
export const signInWithGoogle = (credential, rememberMe) => openSession("google", { credential, rememberMe });

export async function beginGoogle() {
    // Serialize the first browser cookie across tabs without blocking email login indefinitely.
    return withSessionLock(async () => {
        const request = new AbortController();
        const timer = window.setTimeout(() => request.abort(), 12000);
        try {
            const response = await sessionRequest("google/begin", {}, request.signal);
            if (response.ok) return await response.json();
        } catch {
            // Keep network failures separate from the email form.
        } finally {
            clearTimeout(timer);
        }
        throw new Error("Google sign-in is unavailable. Try again or use email.");
    });
}

async function openSession(action, body) {
    return withSessionLock(async () => {
        const response = await sessionRequest(action, body);
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not sign in.");
        clearSessionCache();
        clearOutboxStorage();
        keepAccess(data);
        localStorage.removeItem("token");
        localStorage.setItem("user", JSON.stringify(data.user));
        publish("login");
    });
}

export async function signOut() {
    return withSessionLock(async () => {
        const response = await sessionRequest("logout");
        if (!response.ok) throw new Error("Could not sign out. Try again.");
        clearLocal();
        publish("logout");
    });
}

export function getAccess(force = false) {
    if (!force && access && access.until > Date.now() + 2000) return Promise.resolve(access);
    if (pending) return pending;
    if (ended) return Promise.resolve(null);
    const epoch = localStorage.getItem(marker);
    const legacy = android ? null : localStorage.getItem("token");
    if (!force && legacy) return Promise.resolve({ token: legacy, legacy: true });

    pending = withSessionLock(async () => {
        if (epoch !== localStorage.getItem(marker) || ended) throw new Error("Session changed");
        if (legacy && localStorage.getItem("token") === legacy) {
            const probe = await fetch(`${api}/api/users/profile`, {
                headers: { Authorization: "Bearer " + legacy }, credentials: "omit", cache: "no-store"
            });
            if (epoch !== localStorage.getItem(marker)) throw new Error("Session changed");
            if (probe.ok) return { token: legacy, legacy: true };
            if (probe.status !== 401) throw new Error("Session temporarily unavailable");
        }
        const response = await sessionRequest("refresh");
        if (epoch !== localStorage.getItem(marker)) throw new Error("Session changed");
        if (response.status === 401) {
            const hadCredentials = Boolean(access || legacy);
            clearLocal();
            if (hadCredentials) window.location.replace(postLoginPath(window.location.pathname, true, window.location.search));
            return null;
        }
        if (!response.ok) throw new Error("Session temporarily unavailable");
        const data = await response.json();
        if (epoch !== localStorage.getItem(marker)) throw new Error("Session changed");
        const expected = access?.userId || phoneCache?.owner;
        if (expected && expected !== String(data.userId)) {
            clearSessionCache();
            window.location.replace("/chat");
            throw new Error("Account changed");
        }
        localStorage.removeItem("token");
        return keepAccess(data);
    }).finally(() => { pending = null; });
    return pending;
}

export async function authFetch(url, options = {}) {
    const destination = new URL(url, location.href);
    if (destination.origin !== new URL(api || "/", location.href).origin || !destination.pathname.startsWith("/api/")) {
        throw new Error("Unexpected API destination");
    }
    const epoch = localStorage.getItem(marker);
    const send = (entry) => {
        if (epoch !== localStorage.getItem(marker)) throw new Error("Account changed");
        const headers = new Headers(options.headers);
        headers.set("Authorization", "Bearer " + entry.token);
        return fetch(url, { ...options, headers, credentials: "omit" });
    };
    const entry = await getAccess();
    if (!entry) return Response.json({ success: false, message: "Sign in again" }, { status: 401 });
    const response = await send(entry);
    if (response.status !== 401 || response.headers.get("WWW-Authenticate") !== "Bearer") return response;
    // The authentication middleware rejected the request before a route could mutate data.
    const next = access && access !== entry ? access : await getAccess(true);
    if (!next) return response;
    if (entry.legacy && !next.legacy) {
        // An old tab can discover a different browser session. Reopen before sending any mutation.
        clearSessionCache();
        window.location.replace("/chat");
        return response;
    }
    if (entry.userId && next.userId !== entry.userId) return response;
    return send(next);
}

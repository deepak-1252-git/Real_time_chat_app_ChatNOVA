import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";

// Exercise the actual registration module with the Android bridge and HTTP
// replaced at bundle time. Nothing is written to dist or sent to Firebase.
async function registration() {
    const mocks = new Map([
        ["@capacitor/push-notifications", "PushNotifications"], ["./bridge", "nativeSession"],
        ["./callMedia", "callMedia"], ["../auth/webSession", "authFetch"]
    ]);
    const result = await build({
        root: fileURLToPath(new URL("../", import.meta.url)), configFile: false,
        envFile: false, logLevel: "error",
        plugins: [{
            name: "android-mocks", enforce: "pre",
            resolveId(id) { if (mocks.has(id)) return "\0fixture:" + mocks.get(id); },
            load(id) {
                if (id.startsWith("\0fixture:")) {
                    const name = id.slice(9);
                    return "export const " + name + " = globalThis.fixture." + name;
                }
            }
        }],
        build: { write: false, minify: false, lib: { entry: "src/android/notifications.js", formats: ["es"] } }
    });
    const code = (Array.isArray(result) ? result[0] : result).output[0].code;
    return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

test("registration follows consent, survives temporary failure and detaches on account change", async t => {
    const events = new EventTarget();
    const storage = new Map(), callbacks = new Map(), requests = [], routes = [];
    let permission = "prompt", prompts = 0, available = false;
    const fixture = {
        nativeSession: { settings: async () => ({ push: true, alertsAllowed: permission === "granted" }) },
        callMedia: { settings: async () => {} },
        PushNotifications: {
            async addListener(name, fn) {
                callbacks.set(name, fn);
                return { remove: () => callbacks.delete(name) };
            },
            async checkPermissions() { return { receive: permission }; },
            async requestPermissions() { prompts++; return { receive: permission = "granted" }; },
            async register() { callbacks.get("registration")({ value: "phone-token" }); },
            async unregister() {},
            async removeAllDeliveredNotifications() {}
        },
        async authFetch(url, init) {
            requests.push({ url, ...init });
            return new Response(null, { status: available ? 204 : 503 });
        }
    };
    const globals = { window: events, fixture, localStorage: {
        getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k)
    } };
    for (const [name, value] of Object.entries(globals)) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { value, configurable: true });
        t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
    }
    const push = await registration();
    const owner = "a".repeat(24);
    const stop = push.watchPush(owner, (...args) => routes.push(args));
    await tick();
    events.dispatchEvent(new Event("online"));
    await tick();
    assert.equal(push.getPushState(), "disabled");
    assert.equal(requests.length, 0);
    await push.enablePush();
    await tick();
    assert.equal(push.getPushState(), "server");
    available = true;
    events.dispatchEvent(new Event("online"));
    await tick();
    assert.equal(push.getPushState(), "enabled");
    assert.equal(prompts, 1);
    assert.deepEqual(requests.map(r => r.method), ["PUT", "PUT"]);
    assert.deepEqual(JSON.parse(requests[1].body), { token: "phone-token", activityChannel: "activity_v2" });
    const tap = callbacks.get("pushNotificationActionPerformed");
    for (const account of ["wrong", owner]) tap({ notification: { data: { account, screen: "activity" } } });
    assert.deepEqual(routes, [["/chat?view=activity"]]);
    await push.disablePush();
    events.dispatchEvent(new Event("chatnova-resume"));
    await tick();
    assert.equal(push.getPushState(), "disabled");
    assert.deepEqual(requests.map(r => r.method), ["PUT", "PUT", "DELETE"]);
    stop();
    await tick();
    assert.equal(callbacks.size, 0);
    tap({ notification: { data: { account: owner, screen: "activity" } } });
    assert.equal(routes.length, 1);
    assert.equal(storage.has("chatnova.android.pushOwner"), false);
});

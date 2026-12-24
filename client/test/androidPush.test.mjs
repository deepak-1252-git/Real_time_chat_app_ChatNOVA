import test from "node:test";
import assert from "node:assert/strict";
import { destination, retryPush } from "../src/android/pushPolicy.js";
import { getPushState, setPushState, subscribePush } from "../src/android/pushState.js";
import { snapshot, day } from "../src/android/snapshots.js";
import { validRelease, offer } from "../src/android/updatePolicy.js";
import { releaseMetadata } from "../scripts/releaseMetadata.mjs";
import version from "../android/release.json" with { type: "json" };
import config from "../capacitor.config.json" with { type: "json" };

const account = "a".repeat(24), target = "b".repeat(24);
test("tap navigation is scoped to the signed-in owner and safe internal screens", () => {
    const route = screen => destination({ screen, account, target }, account);
    assert.deepEqual(route("inbox"), ["/chat", { state: { chatPeer: target } }]);
    assert.deepEqual(route("group"), ["/chat?group=" + target]);
    assert.deepEqual(route("requests"), ["/chat", { state: { requests: true } }]);
    assert.deepEqual(route("activity"), ["/chat?view=activity"]);
    assert.deepEqual(route("https://example.invalid"), ["/chat"]);
    assert.deepEqual(destination({ screen: "group", account, target: "../elsewhere" }, account), ["/chat"]);
    assert.equal(destination({ screen: "inbox", account, target }, target), null);
    assert.equal(destination({ screen: "activity" }, account), null);
    assert.equal(destination(null, null), null);
});

test("network recovery retries only opted-in alerts and never interrupts disable", () => {
    for (const state of ["failed", "server", "blocked"]) {
        assert.equal(retryPush(state, false), false);
        assert.equal(retryPush(state, true), true);
    }
    for (const state of ["disabled", "removing", "remove-failed", "enabled", "registering", "checking", "unavailable"]) {
        assert.equal(retryPush(state, true), false);
    }
});

test("foreground presentation is configured and sound state subscribers detach", () => {
    assert.deepEqual(config.plugins.PushNotifications.presentationOptions, ["alert", "sound", "badge"]);
    const events = [];
    const stop = subscribePush(() => events.push(getPushState()));
    setPushState("enabled");
    setPushState("enabled");
    stop();
    setPushState("checking");
    assert.deepEqual(events, ["enabled"]);
});

test("restored previews filter expired messages and never persist credentials or full threads", () => {
    const now = Date.now();
    const data = { token: "sensitive", unreadCounts: { old: 1, fresh: 2 },
        lastMessages: { old: { createdAt: new Date(now - day) }, fresh: { createdAt: new Date(now) } } };
    const cached = snapshot(["inbox"], data, now);
    assert.deepEqual(cached.unreadCounts, { fresh: 2 });
    assert.equal(cached.lastMessages.old, undefined);
    assert.equal(cached.token, undefined);
    assert.equal(snapshot(["messages", target], data, now), null);
    assert.ok(data.lastMessages.old);
});

test("v2.0 can accept the new optional release only with the canonical APK filename", () => {
    const metadata = releaseMetadata(Buffer.from("test fixture"), String(version.versionCode), version.versionName);
    const store = { getItem: () => null };
    assert.ok(validRelease(metadata));
    assert.equal(offer(metadata, 11, store).required, false);
    assert.equal(offer(metadata, version.versionCode, store), null);
    assert.equal(validRelease({ ...metadata, apkUrl: metadata.apkUrl.replace("app-release.apk", "app-ChatNOVA.apk") }), false);
    assert.throws(() => releaseMetadata(Buffer.from("test fixture"), "11", "2.0"));
});

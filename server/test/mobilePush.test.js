const { test } = require("node:test");
const assert = require("node:assert/strict");
const { GoogleAuth } = require("google-auth-library");
const { checkConfig, errorCode } = require("../services/pushConfig");
const User = require("../models/userModel");
const DeviceSession = require("../models/DeviceSession");

// This test process always uses a mock transport, never a local credential.
process.env.FCM_PROJECT_ID = "demo-chat";
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
delete process.env.RENDER;
const { payload, sendPush } = require("../services/mobilePush");
const account = "a".repeat(24), target = "1".repeat(24);

test("DM and group alerts last 24 hours and contain only opaque routing fields", () => {
    for (const [kind, screen] of [["message", "inbox"], ["group", "group"]]) {
        const { message } = payload("fixture", kind, account, target);
        assert.deepEqual(message.data, { screen, account, target });
        assert.equal(message.android.ttl, "86400s");
        assert.equal(message.android.notification.channel_id, "messages");
        assert.equal(message.android.notification.tag, screen + "-" + target);
    }
    const bad = payload("fixture", "message", "Alice", "Sensitive text");
    assert.deepEqual(bad.message.data, { screen: "inbox" });
    assert.doesNotMatch(JSON.stringify(bad), /Alice|Sensitive/);
});

test("v2.0 activity stays on the old channel and v2.1 supports sound", () => {
    for (const kind of ["like", "comment", "mention", "activity"]) {
        const next = payload("fixture", kind, account, target, true).message;
        const old = payload("fixture", kind, account, target, false).message;
        assert.deepEqual(next.data, { screen: "activity", account });
        assert.equal(next.android.notification.channel_id, "activity_v2");
        assert.equal(next.android.notification.default_sound, true);
        assert.equal(next.android.ttl, "300s");
        assert.equal(old.android.notification.channel_id, "activity");
        assert.equal(old.android.notification.default_sound, undefined);
    }
});

test("requests keep their short TTL and never expose thread IDs", () => {
    const request = payload("fixture", "connection_request", account, target).message;
    assert.deepEqual(request.data, { screen: "requests", account });
    assert.equal(request.android.ttl, "300s");
    assert.equal(request.android.notification.channel_id, "requests");
});

test("Render refuses absent, leaked, mismatched and malformed server credentials", () => {
    const env = { FCM_PROJECT_ID: "demo-chat", RENDER: "true" };
    assert.equal(checkConfig({}), "DISABLED");
    assert.equal(checkConfig({ FCM_PROJECT_ID: "../demo" }), "INVALID_PROJECT");
    assert.equal(checkConfig(env), "NO_SECRET_FILE");
    env.GOOGLE_APPLICATION_CREDENTIALS = "/example/file";
    const check = data => checkConfig(env, () => JSON.stringify({ type: "service_account", ...data }));
    assert.equal(check({ private_key_id: "D0476C29example" }), "ROTATION_REQUIRED");
    assert.equal(check({ project_id: "other" }), "PROJECT_MISMATCH");
    assert.equal(check({ project_id: "demo-chat", private_key_id: "test", private_key: "not-a-key",
        client_email: "test@example.test" }), "INVALID_CREDENTIAL");
    assert.equal(checkConfig(env, () => { throw Error("secret path"); }), "INVALID_CREDENTIAL");
});

const failure = (code, status = "NOT_FOUND") => ({
    response: { data: { error: { status, message: "private text", details: [{ errorCode: code }] } } }
});
test("FCM diagnostics never return freeform provider text", () => {
    assert.equal(errorCode(failure("UNREGISTERED")), "UNREGISTERED");
    assert.equal(errorCode(failure("private token", "secret")), "UNKNOWN");
    assert.equal(errorCode(failure(null, "PERMISSION_DENIED")), "PERMISSION_DENIED");
    assert.equal(errorCode(Error("private data")), "UNKNOWN");
});

test("FCM errors remove only a stale token, matching its session and token atomically", async t => {
    const db = data => ({ select() { return this; }, async lean() { return data; } });
    const calls = [], changes = [], logs = [];
    const devices = [{ _id: 1, pushToken: "old-token" }, { _id: 2, pushToken: "new-token", activityV2: true }];
    t.mock.method(User, "findById", () => db({ authVersion: 4 }));
    const lookup = t.mock.method(DeviceSession, "find", () => db(devices));
    t.mock.method(DeviceSession, "updateOne", async (...args) => { changes.push(args); });
    t.mock.method(console, "warn", (...args) => logs.push(args));
    t.mock.method(GoogleAuth.prototype, "getClient", async () => ({
        async request({ data }) {
            calls.push(data.message.android.notification.channel_id);
            throw failure(data.message.token === "old-token" ? "UNREGISTERED" : "UNAVAILABLE");
        }
    }));
    await sendPush(account, "mention", target);
    const filter = lookup.mock.calls[0].arguments[0];
    assert.equal(filter.authVersion, 4);
    assert.equal(filter.mobile, true);
    assert.equal(filter.revokedAt, null);
    assert.ok(filter.expiresAt.$gt instanceof Date);
    assert.deepEqual(calls, ["activity", "activity_v2"]);
    assert.deepEqual(changes, [[{ _id: 1, pushToken: "old-token" }, { $unset: { pushToken: 1, activityV2: 1 } }]]);
    assert.deepEqual(logs, [["Android FCM:", "UNREGISTERED"], ["Android FCM:", "UNAVAILABLE"]]);
});

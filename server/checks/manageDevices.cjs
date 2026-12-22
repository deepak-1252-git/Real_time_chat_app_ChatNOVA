// Called by the isolated MongoDB/HTTP/Socket.IO fixture in deviceSessions.cjs.
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { ObjectId } = require("mongodb");

module.exports = async function checkDeviceManagement({ request, connect, login, register, user, oldToken, baseURL, origin, sessions }) {
    const path = "/api/auth/sessions";
    const actor = await login();
    const list = async (token, suffix = "") => {
        const response = await request(path + suffix, "GET", undefined, token);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        return response.json();
    };
    const end = (token, id) => request(path + "/" + id, "DELETE", undefined, token);
    const profile = (token) => request("/api/users/me", "GET", undefined, token);
    const foreign = { ...user, username: "OtherSessionOwner", email: "other-session-owner@example.test" };
    await register(foreign);
    const stranger = await (await request("/api/auth/login", "POST", foreign)).json();

    const web = (action, body, cookie) => fetch(baseURL + "/api/auth/web/" + action, {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "X-ChatNOVA-Web": "1",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Firefox/128.0", ...(cookie && { Cookie: cookie }) },
        body: JSON.stringify(body || {})
    });
    const response = await web("login", user);
    const cookie = response.headers.get("set-cookie").split(";")[0];
    const target = await response.json();
    const targetId = (await list(target.token)).current.id;
    const foreignId = (await list(stranger.token)).current.id;
    const userId = new ObjectId(actor.user.id);
    const now = new Date();
    const newRecord = () => ({ userId, platform: "Linux", createdAt: now, expiresAt: new Date(+now + 60000), revokedAt: null });
    const fixtures = Array.from({ length: 18 }, newRecord);
    fixtures.push({ ...newRecord(), expiresAt: new Date(+now - 1000) }, { ...newRecord(), revokedAt: now });
    const inserted = await sessions.insertMany(fixtures);

    const first = await list(actor.token);
    assert.equal(first.devices.length, 15);
    assert.ok(first.nextCursor);
    assert.equal(first.current.platform, "Android");
    const second = await list(actor.token, "?before=" + first.nextCursor);
    assert.equal(second.nextCursor, null);
    const rows = [...first.devices, ...second.devices];
    const ids = new Set(rows.map(row => row.id));
    assert.equal(ids.size, rows.length);
    assert.equal(rows.find(row => row.id === targetId).browser, "Firefox");
    for (const row of [first.current, ...rows]) assert.deepEqual(Object.keys(row).sort(), ["browser", "id", "platform", "signedInAt"]);
    for (const id of [first.current.id, foreignId, String(inserted.insertedIds[18]), String(inserted.insertedIds[19])]) {
        assert.ok(!ids.has(id));
    }
    assert.equal((await request(path, "GET")).status, 401);
    assert.equal((await request(path, "GET", undefined, oldToken)).status, 403);
    assert.equal((await end(oldToken, targetId)).status, 403);
    assert.equal((await end(actor.token, first.current.id)).status, 409);
    assert.equal((await request(path + "?before=invalid", "GET", undefined, actor.token)).status, 400);
    assert.equal((await end(actor.token, "invalid")).status, 400);
    const keep = await connect(actor.token);
    const one = await connect(target.token);
    const two = await connect(target.token, "polling");
    assert.ok(keep && one && two);
    assert.equal((await end(stranger.token, targetId)).status, 204);
    assert.equal((await profile(target.token)).status, 200);
    assert.ok(one.connected && two.connected);

    const deadline = () => ({ signal: AbortSignal.timeout(6000) });
    const disconnected = Promise.all([once(one, "disconnect", deadline()), once(two, "disconnect", deadline())]);
    const revoked = once(one, "sessionRevoked", deadline());
    const ended = await Promise.all([end(actor.token, targetId), end(actor.token, targetId)]);
    assert.ok(ended.every(result => result.status === 204));
    await Promise.all([disconnected, revoked]);
    assert.ok(keep.connected);
    assert.equal((await profile(actor.token)).status, 200);
    assert.equal((await profile(stranger.token)).status, 200);
    assert.equal((await profile(target.token)).status, 401);
    assert.equal((await web("refresh", {}, cookie)).status, 401);
    assert.equal(await connect(target.token), null);
    const after = await list(actor.token);
    const next = await list(actor.token, "?before=" + after.nextCursor);
    assert.ok(![...after.devices, ...next.devices].some(row => row.id === targetId));
    // Use a separate account so the caller's other test sessions stay valid.
    const another = await (await request("/api/auth/login", "POST", foreign)).json();
    await sessions.insertMany(Array.from({ length: 18 }, () => ({
        ...newRecord(), userId: new ObjectId(stranger.user.id), expiresAt: new Date(Date.now() + 60000)
    })));
    assert.equal((await end(stranger.token, "others")).status, 204);
    assert.equal((await end(stranger.token, "others")).status, 204);
    assert.equal((await profile(another.token)).status, 401);
    assert.deepEqual((await list(stranger.token)).devices, []);
    assert.equal((await profile(actor.token)).status, 200);
    assert.equal((await request("/api/users/me", "DELETE", { password: foreign.password }, stranger.token)).status, 200);
};

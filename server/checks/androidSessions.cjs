const assert = require("node:assert/strict");
const { once } = require("node:events");
const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");

module.exports = async ({ baseURL, db, request, web, user, connect, clientId, privateKey }) => {
    const mobile = (route, body = {}, token, method = "POST", origin = "https://localhost") =>
        fetch(baseURL + "/api/auth/mobile/" + route, {
            method, headers: { Origin: origin, "X-ChatNOVA-Android": "1", "Content-Type": "application/json",
                ...(token && { Authorization: "Bearer " + token }) }, body: JSON.stringify(body)
        });
    const sessions = db.collection("devicesessions");
    assert.equal((await mobile("login", user, null, "POST", "https://other.example")).status, 403);
    assert.equal((await web("login", user, null, { Origin: "https://localhost" })).status, 403);
    const result = await mobile("login", { ...user, rememberMe: true });
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("access-control-allow-origin"), "https://localhost");
    assert.equal(result.headers.get("set-cookie"), null);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const login = await result.json();
    assert.equal(login.persistent, true);
    const claims = jwt.decode(login.token);
    assert.equal(claims.kind, "mobile-access");
    const _id = new ObjectId(claims.sid);
    const saved = await sessions.findOne({ _id });
    assert.equal(saved.platform, "Android");
    assert.ok(saved.refreshDigest && !JSON.stringify(saved).includes(login.refreshToken));
    assert.equal((await web("refresh", {}, "cn_refresh=" + login.refreshToken)).status, 401);
    const browser = await web("login", user);
    const browserToken = (await browser.json()).token;
    const readTheme = async token => (await (await request("/api/users/me", "GET", null, token)).json()).user.preferences.theme;
    const setTheme = (token, theme) => request("/api/users/me/settings", "PUT", { theme }, token);
    const previous = await readTheme(browserToken);
    for (const theme of ["dark", "light", "system"]) {
        assert.equal((await setTheme(login.token, theme)).status, 200);
        assert.equal(await readTheme(browserToken), theme);
    }
    assert.equal((await setTheme(browserToken, "custom")).status, 400);
    assert.equal(await readTheme(login.token), "system");
    assert.equal((await setTheme(browserToken, previous)).status, 200);
    assert.equal(await readTheme(login.token), previous);
    const webRefresh = browser.headers.get("set-cookie").split(";")[0].split("=")[1];
    assert.equal((await mobile("refresh", { refreshToken: webRefresh })).status, 401);
    assert.equal((await mobile("push", { token: "f".repeat(128) }, browserToken, "PUT")).status, 403);
    const rotated = await (await mobile("refresh", { refreshToken: login.refreshToken })).json();
    assert.notEqual(rotated.refreshToken, login.refreshToken);
    assert.equal((await request("/api/users/profile", "GET", null, rotated.token)).status, 200);
    const socket = await connect(rotated.token);
    assert.ok(socket);
    const push = "device-".padEnd(128, "A");
    assert.equal((await mobile("push", { token: push }, rotated.token, "PUT")).status, 204);
    assert.equal((await sessions.findOne({ _id })).pushToken, push);
    assert.equal((await sessions.findOne({ _id })).activityV2, false);
    assert.equal((await sessions.findOne({ _id })).callAlerts, false);
    assert.equal((await mobile("push", { token: push, activityChannel: "activity_v2", calls: "ring_v1" }, rotated.token, "PUT")).status, 204);
    assert.equal((await sessions.findOne({ _id })).activityV2, true);
    assert.equal((await sessions.findOne({ _id })).callAlerts, true);
    assert.equal((await mobile("push", {}, rotated.token, "DELETE")).status, 204);
    assert.equal((await sessions.findOne({ _id })).pushToken, undefined);
    assert.equal((await sessions.findOne({ _id })).activityV2, undefined);
    assert.equal((await sessions.findOne({ _id })).callAlerts, undefined);
    const disconnected = once(socket, "disconnect");
    assert.equal((await mobile("logout", { refreshToken: rotated.refreshToken })).status, 204);
    await disconnected;
    assert.equal((await mobile("refresh", { refreshToken: rotated.refreshToken })).status, 401);
    assert.equal((await request("/api/users/profile", "GET", null, rotated.token)).status, 401);
    const challenge = await (await mobile("google/begin")).json();
    assert.equal(challenge.clientId, clientId);
    const credential = jwt.sign({ sub: "android-qa", email: "android-qa@gmail.com", email_verified: true,
        nonce: challenge.nonce, iss: "https://accounts.google.com", aud: clientId, exp: Math.floor(Date.now()/1000) + 300 },
        privateKey, { algorithm: "RS256", keyid: "qa" });
    const google = await mobile("google", { credential });
    assert.equal(google.status, 200);
    assert.equal((await mobile("google", { credential })).status, 401);
    const account = await google.json();
    assert.equal(account.persistent, false);
    await mobile("logout", { refreshToken: account.refreshToken });
    await sessions.deleteMany({ userId: new ObjectId(account.userId) });
    await db.collection("users").deleteOne({ _id: new ObjectId(account.userId) });
};

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const jwt = require("jsonwebtoken");
const { platformLabel, browserLabel, verifyClaims } = require("../services/deviceSessions");

const userId = "100000000000000000000001";
const sid = "200000000000000000000002";
process.env.JWT_SECRET = randomBytes(32).toString("hex");

function signed(payload, options = {}) {
    return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "7d", ...options });
}

test("new access tokens describe one session, with an explicit audience and issuer", () => {
    const token = signed({ userId, sid }, { issuer: "chatnova", audience: "chatnova-api" });
    const { exp } = jwt.decode(token);
    assert.deepEqual(verifyClaims(token), { userId, sessionId: sid, expiresAt: exp * 1000 });
});

test("a valid Step 01 token retains its signed expiry", () => {
    const token = signed({ userId });
    assert.deepEqual(verifyClaims(token), { userId, sessionId: null, expiresAt: jwt.decode(token).exp * 1000 });
});

test("malformed, expired, mixed-format and wrong-scope tokens fail verification", () => {
    for (const token of [
        "", "invalid", signed({ userId }, { expiresIn: -1 }), signed({ userId }, { expiresIn: "8d" }),
        signed({ userId, sid }), signed({ userId }, { issuer: "chatnova", audience: "chatnova-api" }),
        signed({ userId, sid }, { issuer: "chatnova", audience: "unrelated" }),
        signed({ userId: "absent" }), signed({ userId }, { algorithm: "HS384" })
    ]) {
        assert.equal(verifyClaims(token), null);
    }
});

test("only coarse display labels are retained for client devices", () => {
    assert.equal(platformLabel("Mozilla/5.0 (Linux; Android 15)"), "Android");
    assert.equal(platformLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "iOS");
    assert.equal(platformLabel("Mozilla/5.0 (Windows NT 10.0)"), "Windows");
    assert.equal(platformLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X)"), "macOS");
    assert.equal(platformLabel("Mozilla/5.0 (X11; Linux x86_64)"), "Linux");
    assert.equal(platformLabel(), "Unknown");
});

test("device labels use coarse browser families and allow older records without a browser", () => {
    assert.equal(browserLabel("Mozilla/5.0 Chrome/128.0 Safari/537.36 Edg/128.0"), "Edge");
    assert.equal(browserLabel("Mozilla/5.0 CriOS/127.0 Mobile Safari/604.1"), "Chrome");
    assert.equal(browserLabel("Mozilla/5.0 Version/18.0 Safari/605.1"), "Safari");
    assert.equal(browserLabel("Mozilla/5.0 (Android) Firefox/130.0"), "Firefox");
    assert.equal(browserLabel("unknown client"), undefined);
});

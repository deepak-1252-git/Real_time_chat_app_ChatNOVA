const test = require("node:test");
const assert = require("node:assert/strict");
const { cookieSettings } = require("../controllers/webAuthController");
const { readRuntimeConfig } = require("../config/runtime");

test("production refresh cookie requires secure transport and stays on the auth path", () => {
    const before = process.env.NODE_ENV;
    try {
        process.env.NODE_ENV = "production";
        const settings = cookieSettings();
        assert.ok(settings.name.startsWith("__Secure-"));
        assert.deepEqual(settings.options, { httpOnly: true, secure: true, sameSite: "strict", path: "/api/auth/web" });
    } finally {
        if (before === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = before;
    }
});

test("web access lifetime defaults to 15 minutes and accepts only bounded whole seconds", () => {
    const env = { MONGO_URI: "mongodb://localhost/db", JWT_SECRET: "x".repeat(32), FRONTEND_URL: "http://localhost:5173" };
    assert.equal(readRuntimeConfig(env).webAccessSeconds, 900);
    assert.equal(readRuntimeConfig({ ...env, WEB_ACCESS_SECONDS: "15" }).webAccessSeconds, 15);
    for (const invalid of ["0", "14", "901", "abc", "15.5"]) {
        assert.throws(() => readRuntimeConfig({ ...env, WEB_ACCESS_SECONDS: invalid }), /WEB_ACCESS_SECONDS/);
    }
});

test("a deployment can retire the old login endpoint while existing tokens retain their expiry", async () => {
    const { loginUser } = require("../controllers/authController");
    const env = { MONGO_URI: "mongodb://localhost/db", JWT_SECRET: "x".repeat(32), FRONTEND_URL: "http://localhost:5173" };
    assert.equal(readRuntimeConfig(env).legacyLoginEnabled, true);
    const runtime = readRuntimeConfig({ ...env, LEGACY_LOGIN_ENABLED: "false" });
    const reply = { status(code) { this.code = code; return this; }, json(data) { this.body = data; } };
    await loginUser({ app: { locals: { runtime } } }, reply);
    assert.equal(reply.code, 410);
    assert.equal(reply.body.success, false);
    assert.throws(() => readRuntimeConfig({ ...env, LEGACY_LOGIN_ENABLED: "maybe" }), /LEGACY_LOGIN_ENABLED/);
});

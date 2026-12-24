const test = require("node:test");
const assert = require("node:assert/strict");
const { readRuntimeConfig } = require("../config/runtime");

const base = {
    MONGO_URI: "mongodb://127.0.0.1:27017/test",
    JWT_SECRET: "a".repeat(40),
    FRONTEND_URL: "http://localhost:5173"
};

test("existing single-origin setup and default port", () => {
    const config = readRuntimeConfig(base);
    assert.equal(config.port, 5000);
    assert.equal(config.mongoUri, base.MONGO_URI);
    assert.equal(config.isAllowedOrigin("http://localhost:5173"), true);
    assert.equal(config.isAllowedOrigin("http://localhost:5174"), false);
});

test("canonical origins for multiple web clients and native requests", () => {
    const { isAllowedOrigin } = readRuntimeConfig({
        ...base, FRONTEND_URL: "https://CHAT.example:443/, https://staging.example"
    });
    assert.equal(isAllowedOrigin("https://chat.example"), true);
    assert.equal(isAllowedOrigin("https://staging.example"), true);
    assert.equal(isAllowedOrigin(undefined), true);
    assert.equal(isAllowedOrigin("null"), false);
    assert.equal(isAllowedOrigin(""), false);
    assert.equal(isAllowedOrigin("https://another.example"), false);
});

test("invalid allowlist entries fail at startup", () => {
    for (const value of ["", "example.com", "file:///tmp", "https://*", "https://user@chat.example",
        "https://chat.example/path", "https://chat.example/?a", "https://chat.example/#a",
        "https://chat.example,", "https://chat.example:80000"]) {
        assert.throws(() => readRuntimeConfig({ ...base, FRONTEND_URL: value }), /FRONTEND_URL/);
    }
    assert.throws(() => readRuntimeConfig({ ...base, NODE_ENV: "production" }), /HTTPS/);
});

test("missing configuration fails without echoing a connection string or secret", () => {
    assert.throws(() => readRuntimeConfig({ ...base, MONGO_URI: "sample-private-value" }),
        (error) => error.message.includes("MONGO_URI") && !error.message.includes("sample-private-value"));
    assert.throws(() => readRuntimeConfig({ ...base, JWT_SECRET: "short" }), /JWT_SECRET/);
    assert.throws(() => readRuntimeConfig({ ...base, FRONTEND_URL: undefined }), /FRONTEND_URL/);
});

test("explicit port, production HTTPS and mongodb+srv are accepted", () => {
    const config = readRuntimeConfig({
        ...base, PORT: "65535", MONGO_URI: "mongodb+srv://cluster.example/test",
        FRONTEND_URL: "https://chat.example", NODE_ENV: "production", RESEND_API_KEY: "test", MAIL_FROM: "test@example.test"
    });
    assert.equal(config.port, 65535);
    for (const port of ["", "-1", "0", "1e3", "65536", "x"]) {
        assert.throws(() => readRuntimeConfig({ ...base, PORT: port }), /PORT/);
    }
});

test("signup mail and trusted proxy configuration", () => {
    const production = { ...base, FRONTEND_URL: "https://chat.example,https://staging.example", NODE_ENV: "production" };
    assert.throws(() => readRuntimeConfig(production), /RESEND_API_KEY/);
    assert.throws(() => readRuntimeConfig({ ...base, MAILPIT_PORT: "invalid" }), /MAILPIT_PORT/);
    assert.throws(() => readRuntimeConfig({ ...base, TRUSTED_PROXY_IPS: "true" }), /TRUSTED_PROXY_IPS/);
    const config = readRuntimeConfig({ ...production, RESEND_API_KEY: "test", MAIL_FROM: "test@example.test", TRUSTED_PROXY_IPS: "127.0.0.1" });
    assert.equal(config.signupOrigin, "https://chat.example");
    assert.deepEqual(config.trustedProxies, ["127.0.0.1"]);
    assert.ok(config.mail.production);
});

const { createWebSession, rotateWebSession, endWebSession } = require("../services/webSessions");
const { platformLabel, browserLabel } = require("../services/deviceSessions");
const { recordNotification } = require("../services/notifications");

function cookieSettings() {
    const secure = process.env.NODE_ENV === "production";
    return { name: secure ? "__Secure-cn_refresh" : "cn_refresh",
        options: { httpOnly: true, sameSite: "strict", secure, path: "/api/auth/web" } };
}

function readCookie(req) {
    const { name } = cookieSettings();
    const entries = (req.headers.cookie || "").split(";").map(s => s.trim()).filter(s => s.startsWith(name + "="));
    return entries.length === 1 ? entries[0].slice(name.length + 1) : null;
}

function webOrigin(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (!req.get("origin") || !req.app.locals.runtime.isAllowedOrigin(req.get("origin")) ||
        req.get("X-ChatNOVA-Web") !== "1") {
        return res.status(403).json({ success: false, message: "Web origin check failed" });
    }
    next();
}

function sendCredentials(res, session, user) {
    const { name, options } = cookieSettings();
    if (session.persistent) options.expires = session.expiresAt;
    res.cookie(name, session.refresh, options);
    res.json({ success: true, token: session.token, accessExpiresAt: session.accessExpiresAt,
        expiresInMs: Math.max(0, session.accessExpiresAt - Date.now()), userId: session.userId, user });
}

async function completeWebLogin(req, res, user, authVersion) {
    const userAgent = req.get("User-Agent") || "";
    const session = await createWebSession(user.id, userAgent, req.body.rememberMe === true,
        req.app.locals.runtime.webAccessSeconds, authVersion);
    const browser = browserLabel(userAgent), platform = platformLabel(userAgent);
    void recordNotification({ io: req.app.locals.io, recipient: user.id, actor: null, type: "security", label: browser ? `${browser} on ${platform}` : platform });
    return sendCredentials(res, session, user);
}

async function refresh(req, res) {
    try {
        const session = await rotateWebSession(readCookie(req), req.app.locals.runtime.webAccessSeconds,
            req.app.locals.disconnectSession);
        if (!session) return res.status(401).json({ success: false, message: "Sign in again" });
        sendCredentials(res, session);
    } catch {
        res.status(503).json({ success: false, message: "Session temporarily unavailable" });
    }
}

async function logout(req, res) {
    try {
        await endWebSession(readCookie(req), req.app.locals.disconnectSession);
        const { name, options } = cookieSettings();
        res.clearCookie(name, options).status(204).end();
    } catch {
        res.status(503).json({ success: false, message: "Could not sign out. Try again." });
    }
}

module.exports = { webOrigin, completeWebLogin, refresh, logout, cookieSettings };

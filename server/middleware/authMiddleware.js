const { authenticateAccessToken } = require("../services/deviceSessions");

async function protect(req, res, next) {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
        return res.set("WWW-Authenticate", "Bearer").status(401).json({ success: false, message: "Authentication required" });
    }
    try {
        const auth = await authenticateAccessToken(header.slice(7));
        if (!auth) {
            return res.set("WWW-Authenticate", "Bearer").status(401).json({ success: false, message: "Invalid or expired token" });
        }
        req.user = auth;
    } catch {
        return res.status(503).json({ success: false, message: "Sign-in service temporarily unavailable" });
    }
    next();
}

module.exports = protect;

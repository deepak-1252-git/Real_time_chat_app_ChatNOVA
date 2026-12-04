const { createHmac } = require("node:crypto");
const { isIP } = require("node:net");

const defaultStun = "stun:stun.l.google.com:19302";

function validTurnUrl(url) {
    const match = /^(turns?):(\[[a-f\d:]+\]|[a-z\d.-]+)(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/i.exec(url);
    if (!match) return false;
    const [, scheme, host, port, transport] = match;
    if (port && (+port < 1 || +port > 65535)) return false;
    if (scheme === "turns" && transport === "udp") return false;
    if (host.startsWith("[")) return isIP(host.slice(1, -1)) === 6;
    return host.length <= 253 && host.split(".").every(part =>
        /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(part));
}

function readCallIce(env) {
    const policy = env.CALL_ICE_POLICY || "all";
    if (!["all", "relay"].includes(policy)) throw new Error("CALL_ICE_POLICY must be all or relay.");
    const secret = env.TURN_SHARED_SECRET || "";
    const urls = (env.TURN_URLS || "").trim().split(",").map(url => url.trim().toLowerCase());
    if (!urls[0] && urls.length === 1 && !secret && policy === "all") return { urls: [], policy };
    if (urls.length > 8 || !urls.every(validTurnUrl)) throw new Error("Provide valid TURN_URLS for this relay configuration.");
    if (secret.trim() !== secret || Buffer.byteLength(secret) < 32) throw new Error("Set TURN_SHARED_SECRET to a random secret of at least 32 bytes.");
    return { urls, policy, secret };
}

function issueCallIce(config, user, now = Date.now()) {
    const iceServers = config.policy === "all" ? [{ urls: defaultStun }] : [];
    let validForSeconds = null;
    if (config.urls.length) {
        const seconds = Math.floor(now / 1000);
        const expiry = Math.floor(seconds / 60) * 60 + 3600;
        const identity = createHmac("sha256", config.secret).update("call-user:" + user).digest("hex").slice(0, 32);
        const username = expiry + ":" + identity;
        const credential = createHmac("sha1", config.secret).update(username).digest("base64");
        iceServers.push({ urls: config.urls, username, credential });
        validForSeconds = expiry - seconds;
    }
    return { configuration: { iceTransportPolicy: config.policy, iceServers }, validForSeconds };
}
module.exports = { readCallIce, issueCallIce };

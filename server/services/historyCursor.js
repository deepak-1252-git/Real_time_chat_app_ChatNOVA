const { createHmac, timingSafeEqual } = require("node:crypto");

function signature(owner, peer, boundary) {
    return createHmac("sha256", process.env.JWT_SECRET)
        .update(JSON.stringify(["history/v1", String(owner).toLowerCase(), String(peer).toLowerCase(), boundary]))
        .digest("base64url");
}

function encodeCursor(message, owner, peer) {
    const boundary = message.createdAt.getTime() + "." + message._id;
    return boundary + "." + signature(owner, peer, boundary);
}

function decodeCursor(cursor, owner, peer) {
    if (typeof cursor !== "string" || cursor.length > 84) return null;
    const match = /^(\d{13})\.([a-f0-9]{24})\.([\w-]{43})$/.exec(cursor);
    if (!match) return null;
    const [, millis, id, tag] = match;
    const expected = signature(owner, peer, millis + "." + id);
    if (!timingSafeEqual(Buffer.from(tag), Buffer.from(expected))) return null;
    return { createdAt: new Date(Number(millis)), id };
}

module.exports = { encodeCursor, decodeCursor };

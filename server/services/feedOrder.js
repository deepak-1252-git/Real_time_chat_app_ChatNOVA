const { createHash, createHmac } = require("node:crypto");
const { encodeCursor, decodeCursor } = require("./historyCursor");

const pageSize = 6;
const windowSize = pageSize * 4;

// The device session survives access-token refresh. Older tokens have no sid
// and keep their original expiry for their entire lifetime.
function sessionSeed(auth) {
    return createHmac("sha256", process.env.JWT_SECRET)
        .update(JSON.stringify(["community-feed/order/v2", auth.userId, auth.sessionId ?? auth.expiresAt]))
        .digest("hex").slice(0, 32);
}

// Rank only a small, newest-first batch. No collection-wide random sort.
function shuffle(rows, seed) {
    return rows.map(row => ({
        row, rank: createHash("sha256").update(seed + ":" + row._id).digest()
    })).sort((a, b) => a.rank.compare(b.rank)).map(entry => entry.row);
}

function feedCursors(auth) {
    const seed = sessionSeed(auth);
    const scope = "community-feed/v2/" + seed;
    const headScope = scope + "/head";
    const tailScope = (anchor, pending) => scope + "/page/" + anchor + "/" + pending;
    function head(row) {
        return seed + "." + encodeCursor(row, auth.userId, headScope);
    }
    function next(anchor, oldest, remaining) {
        // Save the chronological lower bound, not the last shuffled result.
        // Bind the remaining IDs and the exact head to the existing signed cursor.
        const pending = remaining.map(row => String(row._id)).join("");
        return seed + "." + pending + "." + encodeCursor(oldest, auth.userId, tailScope(anchor, pending));
    }
    function parse(anchor, before) {
        if (anchor === undefined && before === undefined) return {};
        if (typeof anchor !== "string" || anchor.length > 120 || !anchor.startsWith(seed + ".")) return null;
        const upper = decodeCursor(anchor.slice(seed.length + 1), auth.userId, headScope);
        if (!upper) return null;
        if (before === undefined) return { upper };
        if (typeof before !== "string" || before.length > 120 + 24 * (windowSize - 1)) return null;
        const [prefix, pending, ...parts] = before.split(".");
        if (prefix !== seed || !/^(?:[a-f0-9]{24})*$/.test(pending) || pending.length >= windowSize * 24) return null;
        const lower = decodeCursor(parts.join("."), auth.userId, tailScope(anchor, pending));
        if (!lower) return null;
        return { upper, lower, remaining: pending.match(/.{24}/g) || [] };
    }
    return { seed, head, next, parse };
}

module.exports = { feedCursors, shuffle, pageSize, windowSize };

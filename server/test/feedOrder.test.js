const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { feedCursors, shuffle, windowSize } = require("../services/feedOrder");
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const auth = { userId: "reader", sessionId: "session-one", expiresAt: 10 };
const rows = Array.from({ length: windowSize }, (_, i) => ({
    _id: (i + 1).toString(16).padStart(24, "0"), createdAt: new Date(1790000000000 - i)
}));

test("each session ranks the whole recency window deterministically without changing its input", () => {
    const first = shuffle(rows, "one");
    const second = shuffle(rows, "two");
    assert.deepEqual(shuffle([...rows].reverse(), "one"), first);
    assert.notDeepEqual(first.slice(0, 6), second.slice(0, 6));
    assert.notDeepEqual(first.slice(0, 6), rows.slice(0, 6));
    assert.deepEqual(new Set(first), new Set(rows));
    assert.equal(rows[0]._id, "1".padStart(24, "0"));
});

test("fresh access tokens in the same session can resume, another device or viewer cannot", () => {
    const c = feedCursors(auth);
    const anchor = c.head(rows[0]);
    const next = c.next(anchor, rows.at(-1), rows.slice(1));
    const renewed = feedCursors({ ...auth, expiresAt: 99 });
    assert.equal(c.seed, renewed.seed);
    assert.equal(renewed.parse(anchor, next).lower.id, rows.at(-1)._id);
    assert.deepEqual(renewed.parse(anchor, next).remaining, rows.slice(1).map(r => r._id));
    for (const change of [{ sessionId: "other" }, { userId: "other" }]) {
        const other = feedCursors({ ...auth, ...change });
        assert.equal(other.parse(anchor, next), null);
        assert.equal(other.parse(other.head(rows[0]), next), null);
    }
    assert.ok(!anchor.includes(auth.sessionId) && !next.includes(auth.sessionId));
});

test("malformed, substituted or mixed cursors never become a new page", () => {
    const c = feedCursors(auth);
    const anchor = c.head(rows[0]);
    const next = c.next(anchor, rows.at(-1), []);
    assert.deepEqual(c.parse(undefined, undefined), {});
    assert.deepEqual(c.parse(anchor, next).remaining, []);
    assert.equal(c.parse(c.head(rows[1]), next), null);
    assert.equal(c.parse(undefined, next), null);
    for (const bad of [null, "", 42, [], [anchor], {}, "x".repeat(2000), next.slice(1), anchor + "."]) {
        assert.equal(c.parse(bad), null);
        assert.equal(c.parse(anchor, bad), null);
    }
});

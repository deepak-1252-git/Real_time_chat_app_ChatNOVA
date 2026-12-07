const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Secret } = require("otpauth");
const { matchStep } = require("../services/reviewAccess");
const { readReviewers } = require("../config/reviewers");

test("six-digit projection of RFC 6238 Appendix B SHA-1 test at 59 seconds", () => {
    const seed = Secret.fromUTF8("12345678901234567890").base32;
    assert.equal(matchStep(seed, "287082", 59000), 1);
    assert.equal(matchStep(seed, "287082", 89000), 1);
    assert.equal(matchStep(seed, "287082", 90000), null);
    assert.equal(matchStep(seed, 287082, 59000), null);
});

test("reviewer enrollment defaults off and rejects malformed or shared keys without echoing them", () => {
    const first = "a".repeat(24), second = "b".repeat(24), seed = new Secret({ size: 20 }).base32;
    assert.equal(readReviewers().size, 0);
    assert.equal(readReviewers(JSON.stringify({ [first]: seed })).get(first).tag.length, 64);
    for (const value of ["null", "broken", "[]", { badId: seed }, { [first]: seed.toLowerCase() },
        { [first]: seed, [second]: seed }]) {
        assert.throws(() => readReviewers(typeof value === "string" ? value : JSON.stringify(value)),
            err => err.message.includes("REVIEWER_TOTP_KEYS") && !err.message.includes(seed));
    }
});

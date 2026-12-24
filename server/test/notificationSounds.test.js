const { test } = require("node:test");
const assert = require("node:assert/strict");
const { quietNow, validQuietHours } = require("../services/notificationSounds");

test("quiet hours match local wall-clock time and exclude the end minute", () => {
    const hours = { enabled: true, start: "22:00", end: "07:00", timeZone: "Asia/Kolkata" };
    const at = time => new Date("2026-01-01T" + time + ":00Z");
    assert.ok(validQuietHours(hours));
    assert.equal(quietNow(hours, at("16:29")), false);
    assert.equal(quietNow(hours, at("16:30")), true);
    assert.equal(quietNow(hours, at("18:30")), true);
    assert.equal(quietNow(hours, at("01:30")), false);
    assert.equal(quietNow({ ...hours, enabled: false }, at("17:00")), false);
    assert.equal(quietNow(null, at("17:00")), false);
    const dst = { ...hours, start: "01:00", end: "02:00", timeZone: "America/New_York" };
    for (const utc of ["2026-11-01T05:15Z", "2026-11-01T06:15Z"]) assert.ok(quietNow(dst, new Date(utc)));
    assert.equal(quietNow(dst, new Date("2026-11-01T07:00Z")), false);
});

test("invalid schedules do not enter account preferences", () => {
    const base = { enabled: true, start: "09:00", end: "10:00", timeZone: "UTC" };
    for (const change of [{ start: "9:00" }, { start: "24:00" }, { end: "09:00" }, { end: "23:61" },
        { timeZone: "No/Such_Zone" }, { enabled: 1 }, { start: [] }]) assert.equal(validQuietHours({ ...base, ...change }), false);
});

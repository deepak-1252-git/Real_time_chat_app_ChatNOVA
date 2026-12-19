import test from "node:test";
import assert from "node:assert/strict";
import { holdThreshold, storyAge, storyClock, storyDuration, storyQueue, tapAction } from "../src/components/social/storyPlayback.js";

test("the viewer takes an ordered snapshot of IDs without retaining photos or other metadata", () => {
    const rows = [{ _id: "a", photo: "private" }, { _id: "b" }, { _id: "a" }];
    const queue = storyQueue(rows, "b");
    rows.shift();
    rows.push({ _id: "later" });
    assert.deepEqual(queue, { ids: ["a", "b"], start: "b" });
    assert.deepEqual(storyQueue(rows, "missing"), { ids: ["missing"], start: "missing" });
});

test("tap zones work at phone and desktop widths", () => {
    for (const width of [320, 390, 456, 844]) {
        for (const [fraction, expected] of [[0.1, "previous"], [0.5, "toggle"], [0.9, "next"]]) {
            const point = { time: 1, x: width * fraction, y: 100 };
            assert.equal(tapAction(point, { ...point, time: 140 }, width), expected);
        }
    }
});

test("a hold or a drag never becomes a next-story tap on release", () => {
    const point = { time: 0, x: 280, y: 250 };
    for (const change of [{ time: holdThreshold }, { time: 2500 }, { x: 248 }, { y: 270 }]) {
        assert.equal(tapAction(point, { ...point, ...change }, 320), null);
    }
});

test("photo load time, overlapping pauses and time in a background tab are excluded", () => {
    const clock = storyClock();
    assert.equal(clock.read(9000), 0);
    clock.start(9000);
    clock.start(9500);
    assert.equal(clock.read(10000), 1000);
    clock.pause(10200);
    clock.pause(14000);
    assert.equal(clock.read(45000), 1200);
    clock.start(45000);
    assert.equal(clock.read(45500), 1700);
    assert.equal(clock.read(80000), storyDuration);
    assert.equal(storyClock().read(80000), 0);
});

test("a story can stop just before the end and resume from the same point", () => {
    const clock = storyClock();
    clock.start(0);
    clock.pause(storyDuration - 1);
    assert.equal(clock.read(90000), storyDuration - 1);
    clock.start(90000);
    assert.equal(clock.read(90001), 8000);
});

test("relative times handle the hour boundary and minor device clock skew", () => {
    const created = "2026-12-19T06:00:00.000Z";
    const start = Date.parse(created);
    assert.equal(storyAge(created, start - 20000), "Just now");
    assert.equal(storyAge(created, start + 3599000), "59m ago");
    assert.equal(storyAge(created, start + 3600000), "1h ago");
});

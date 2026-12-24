const test = require("node:test");
const assert = require("node:assert/strict");
const { prepareVoice, maxBytes } = require("../services/voiceNote");
const makeWave = require("../checks/fixtures/voice.cjs");

test("PCM duration is derived from complete samples inside the recording limits", () => {
    for (const samples of [4000, 16000, 480000]) {
        const bytes = makeWave(samples);
        const { voiceData, voiceMs } = prepareVoice(bytes);
        assert.equal(voiceData, bytes);
        assert.equal(voiceMs, samples / 16);
    }
    assert.equal(makeWave(480000).length, maxBytes);
    for (const bytes of [Buffer.alloc(4), makeWave(3999), makeWave(480001), makeWave().subarray(0, -1)]) {
        assert.throws(() => prepareVoice(bytes));
    }
});

test("unexpected chunks, codec, channels, sample rate, sizes and appended bytes are rejected", () => {
    for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
        const bytes = makeWave();
        bytes[offset] ^= 1;
        assert.throws(() => prepareVoice(bytes));
    }
    assert.throws(() => prepareVoice(Buffer.concat([makeWave(), Buffer.alloc(10)])));
});

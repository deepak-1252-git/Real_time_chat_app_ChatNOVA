// Make a silent PCM WAV independently of the browser encoder.
module.exports = function waveFixture(samples = 16000) {
    const recording = Buffer.alloc(44 + samples * 2);
    recording.write("RIFF", 0);
    recording.writeUInt32LE(recording.length - 8, 4);
    recording.write("WAVEfmt ", 8);
    recording.writeUInt32LE(16, 16);
    recording.writeUInt16LE(1, 20);
    recording.writeUInt16LE(1, 22);
    recording.writeUInt32LE(16000, 24);
    recording.writeUInt32LE(32000, 28);
    recording.writeUInt16LE(2, 32);
    recording.writeUInt16LE(16, 34);
    recording.write("data", 36);
    recording.writeUInt32LE(samples * 2, 40);
    return recording;
};

// The web recorder writes a standard 44-byte PCM header followed by complete samples.
const sampleRate = 16000;
const byteRate = sampleRate * 2;
const maxBytes = 44 + 30 * byteRate;

function prepareVoice(bytes) {
    const size = bytes.length - 44;
    if (size < byteRate / 4 || bytes.length > maxBytes || size % 2) {
        throw new Error("Invalid voice recording length");
    }
    // latin1 preserves every byte when comparing the RIFF chunk identifiers.
    const pcm = bytes.toString("latin1", 0, 4) === "RIFF" &&
        bytes.readUInt32LE(4) === bytes.length - 8 &&
        bytes.toString("latin1", 8, 16) === "WAVEfmt " &&
        bytes.readUInt32LE(16) === 16 && bytes.readUInt16LE(20) === 1 &&
        bytes.readUInt16LE(22) === 1 && bytes.readUInt32LE(24) === sampleRate &&
        bytes.readUInt32LE(28) === byteRate && bytes.readUInt16LE(32) === 2 &&
        bytes.readUInt16LE(34) === 16 && bytes.toString("latin1", 36, 40) === "data" &&
        bytes.readUInt32LE(40) === size;
    if (!pcm) throw new Error("Invalid PCM voice recording");
    return { voiceData: bytes, voiceMs: Math.round(size * 1000 / byteRate) };
}
module.exports = { prepareVoice, maxBytes };

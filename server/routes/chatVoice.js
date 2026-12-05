const privateMedia = require("./privateMedia");
const { prepareVoice, maxBytes } = require("../services/voiceNote");
module.exports = privateMedia({
    kind: "voice", label: "Voice note", limit: maxBytes, types: ["audio/wav"],
    outputType: "audio/wav", prepare: prepareVoice,
    typeError: "Send a WAV recording.", readError: "Could not read voice note. Maximum duration is 30 seconds.",
    invalid: "Record between a quarter second and 30 seconds of mono 16 kHz PCM audio."
});

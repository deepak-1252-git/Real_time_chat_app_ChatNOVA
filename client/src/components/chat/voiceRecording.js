import processorSource from "./voiceCapture.worklet.js?raw";

// Load the bundled processor without a second request to the WebView's local origin.
async function loadProcessor(context) {
    const url = URL.createObjectURL(new Blob([processorSource], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(url); }
    finally { URL.revokeObjectURL(url); }
}

const rate = 16000;
function wavBlob(samples) {
    const bytes = new ArrayBuffer(44 + samples.length * 2);
    const header = new DataView(bytes);
    function tag(offset, text) {
        for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
    }
    tag(0, "RIFF");
    header.setUint32(4, bytes.byteLength - 8, true);
    tag(8, "WAVEfmt ");
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, 1, true);
    header.setUint32(24, rate, true);
    header.setUint32(28, rate * 2, true);
    header.setUint16(32, 2, true);
    header.setUint16(34, 16, true);
    tag(36, "data");
    header.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) header.setInt16(44 + i * 2, samples[i], true);
    return new Blob([bytes], { type: "audio/wav" });
}

// Abort releases acquired devices immediately, including a permission grant arriving after dismissal.
export async function startVoiceRecording({ signal, onTick, onDone, onError }) {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) {
        throw new Error("Recording needs HTTPS or localhost and a browser with microphone recording support.");
    }
    const context = new AudioContext({ sampleRate: rate });
    let stream, node, closed = false, timer, stopTimer;
    function close() {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearTimeout(stopTimer);
        signal.removeEventListener("abort", close);
        stream?.getTracks().forEach(track => track.stop());
        node?.port.close();
        node?.disconnect();
        context.close().catch(() => {});
    }
    function fail(message) {
        if (closed) return;
        close();
        onError(message);
    }
    function stop() {
        if (closed || stopTimer) return;
        node.port.postMessage("stop");
        stopTimer = setTimeout(() => fail("Recording was interrupted. Try again."), 1500);
    }
    signal.addEventListener("abort", close, { once: true });
    try {
        // Resume during the user's button gesture. A late microphone grant still needs cleanup.
        const [device] = await Promise.all([
            navigator.mediaDevices.getUserMedia({ audio: true }).then(device => {
                if (closed) device.getTracks().forEach(track => track.stop());
                else stream = device;
                return device;
            }),
            context.resume(),
            loadProcessor(context)
        ]);
        if (closed) return;
        if (context.sampleRate !== rate) throw new Error("This browser could not start 16 kHz recording.");
        node = new AudioWorkletNode(context, "chatnova-voice-capture", { channelCount: 1, channelCountMode: "explicit" });
        node.onprocessorerror = () => fail("Audio capture stopped. Try recording again.");
        node.port.onmessage = ({ data }) => {
            if (closed) return;
            if (!data.samples) { onTick(data.second); return; }
            close();
            if (data.samples.length < rate / 4) onError("Recording was too short. Record at least a quarter second.");
            else onDone(wavBlob(data.samples));
        };
        device.getAudioTracks()[0].addEventListener("ended", stop, { once: true });
        context.createMediaStreamSource(device).connect(node);
        node.connect(context.destination);
        timer = setTimeout(stop, 31000);
        return stop;
    } catch (error) {
        close();
        if (error.name === "NotAllowedError") throw new Error("Microphone access was denied. Allow it in your browser to record.");
        if (error.name === "NotFoundError") throw new Error("Connect a microphone and try again.");
        throw error;
    }
}

export function voiceTime(seconds) {
    return "0:" + String(Math.min(30, Math.max(0, seconds))).padStart(2, "0");
}

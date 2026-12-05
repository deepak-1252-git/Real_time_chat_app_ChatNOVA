// The output stays silent. Send one PCM buffer when stopped, plus one clock update per second.
class VoiceCapture extends AudioWorkletProcessor {
    constructor() {
        super();
        this.pcm = new Int16Array(sampleRate * 30);
        this.length = 0;
        this.port.onmessage = () => this.finish();
    }
    finish() {
        if (!this.pcm) return;
        const samples = this.pcm.slice(0, this.length);
        this.pcm = null;
        this.port.postMessage({ samples }, [samples.buffer]);
    }
    process(inputs) {
        if (!this.pcm) return false;
        const channel = inputs[0]?.[0];
        if (!channel) return true;
        const previous = Math.floor(this.length / sampleRate);
        const count = Math.min(channel.length, this.pcm.length - this.length);
        for (let i = 0; i < count; i++) {
            const sample = Math.max(-1, Math.min(1, channel[i]));
            this.pcm[this.length++] = Math.round(sample * (sample < 0 ? 32768 : 32767));
        }
        const second = Math.floor(this.length / sampleRate);
        if (second !== previous) this.port.postMessage({ second });
        if (this.length === this.pcm.length) this.finish();
        return Boolean(this.pcm);
    }
}
registerProcessor("chatnova-voice-capture", VoiceCapture);

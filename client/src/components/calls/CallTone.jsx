import { useEffect, useRef, useState } from "react";

// A looped audio buffer keeps the cadence stable when the browser throttles
// JS timers. No microphone or network access is involved in call-progress tones.
export default function CallTone({ incoming = false, volume = "medium" }) {
    const audio = useRef(null);
    const [blocked, setBlocked] = useState(false);
    useEffect(() => {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        let ctx;
        try {
            ctx = new Context();
            audio.current = ctx;
            const rate = ctx.sampleRate;
            const buffer = ctx.createBuffer(1, rate * (incoming ? 3 : 4), rate);
            const samples = buffer.getChannelData(0);
            const level = incoming ? (volume === "low" ? 0.065 : volume === "high" ? 0.24 : 0.14) : 0.09;
            function pulse(start, duration, hz) {
                const first = Math.round(start * rate);
                const count = Math.floor(duration * rate);
                for (let i = 0; i < count; i++) {
                    const ramp = Math.min(1, i / (rate * 0.012), (count - i) / (rate * 0.032));
                    samples[first + i] = level * ramp * Math.sin(2 * Math.PI * hz * i / rate);
                }
            }
            if (incoming) {
                pulse(0, 0.32, 760);
                pulse(0.47, 0.32, 760);
            } else pulse(0, 1, 425);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(ctx.destination);
            const state = () => { if (audio.current === ctx) setBlocked(ctx.state !== "running"); };
            ctx.onstatechange = state;
            source.start();
            if (incoming) source.stop(ctx.currentTime + 30);
            state();
            ctx.resume().catch(state);
        } catch {
            audio.current = null;
            ctx?.close().catch(() => {});
            return;
        }
        return () => {
            audio.current = null;
            ctx.onstatechange = null;
            ctx.close().catch(() => {});
        };
    }, [incoming, volume]);
    return blocked ? <button type="button" className="call-sound"
        onClick={() => audio.current?.resume().catch(() => {})}>Enable ringing</button> : null;
}

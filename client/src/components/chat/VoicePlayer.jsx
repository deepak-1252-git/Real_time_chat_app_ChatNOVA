import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { voiceTime } from "./voiceRecording";

// ChatNOVA voice notes have a 44-byte header and signed 16-bit mono PCM.
function waveform(buffer) {
    const samples = new DataView(buffer);
    const count = Math.floor((samples.byteLength - 44) / 2);
    const peaks = Array.from({ length: 36 }, (_, i) => {
        let peak = 0;
        const end = Math.floor((i + 1) * count / 36);
        for (let n = Math.floor(i * count / 36); n < end; n++) {
            peak = Math.max(peak, Math.abs(samples.getInt16(44 + n * 2, true)));
        }
        return peak;
    });
    const scale = Math.max(1, ...peaks);
    return peaks.map(n => 4 + Math.round(24 * Math.sqrt(n / scale)));
}

export default function VoicePlayer({ blob, url, duration }) {
    const player = useRef(null);
    const [playing, setPlaying] = useState(false);
    const [time, setTime] = useState(0);
    const [bars, setBars] = useState([]);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let stopped = false;
        blob.arrayBuffer().then(data => { if (!stopped) setBars(waveform(data)); }).catch(() => {});
        return () => { stopped = true; };
    }, [blob]);
    async function toggle() {
        const audio = player.current;
        if (!audio.paused) return audio.pause();
        document.querySelectorAll(".voice-player audio").forEach(el => { if (el !== audio) el.pause(); });
        try { setFailed(false); await audio.play(); }
        catch { setFailed(true); }
    }
    const elapsed = Math.min(duration, time);
    return <div className="voice-player">
        <audio ref={player} src={url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onEnded={() => { setPlaying(false); setTime(0); }} onTimeUpdate={e => setTime(e.currentTarget.currentTime)} />
        <button className="voice-toggle" aria-label={playing ? "Pause voice note" : "Play voice note"} type="button" onClick={toggle}>
            {playing ? <Pause size={16} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}
        </button>
        {failed ? <span role="alert">Can’t play. Retry.</span> : <div className="voice-wave">
            {bars.map((height, i) => <i key={i} aria-hidden="true"
                style={{ height, opacity: i / bars.length < elapsed / duration ? 1 : 0.48 }}/>)}
            <input type="range" min="0" max={duration} step="0.01" value={elapsed} aria-label="Seek voice note"
                aria-valuetext={voiceTime(Math.floor(elapsed)) + " of " + voiceTime(Math.ceil(duration))}
                onChange={event => { player.current.currentTime = Number(event.target.value); setTime(Number(event.target.value)); }} />
        </div>}
        <time aria-label="Voice note duration">{voiceTime(Math.ceil(duration - elapsed))}</time>
    </div>;
}

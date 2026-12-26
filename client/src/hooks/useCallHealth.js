import { useEffect, useState } from "react";
import { audioCounters, audioStatus, networkReady } from "./callHealth";

const initial = { started: null, status: "Connecting audio…", mic: null, remote: null };
const signal = (now, before) => now == null || before == null ? null : now > before + 0.0000001;

// A signalling answer only starts media negotiation. Wait for actual audio
// before starting the visible call timer. All observations stay on this device.
export default function useCallHealth(active, connection) {
    const [health, setHealth] = useState(initial);
    useEffect(() => {
        const pc = connection.current;
        if (!active || !pc) return;
        const since = Date.now();
        let stopped = false, timer, pending = false, previous, started = null, lastPacket = since;
        async function sample() {
            if (pending || stopped || connection.current !== pc) return;
            pending = true;
            clearTimeout(timer);
            let counters = null;
            try { counters = audioCounters(await pc.getStats()); } catch { /* Older WebViews can omit stats. */ }
            if (stopped || connection.current !== pc) return;
            const now = Date.now();
            if (counters?.received && counters.received !== previous?.received) lastPacket = now;
            const hasAudio = counters ? counters.received > 0 : pc.getReceivers().some(({ track }) =>
                track?.kind === "audio" && track.readyState === "live" && !track.muted);
            if (networkReady(pc) && hasAudio && !started) started = now;
            const mic = pc.getSenders().find(s => s.track?.kind === "audio")?.track;
            const status = audioStatus(pc, counters, now - since,
                Boolean(started && counters && now - lastPacket > 7000), mic);
            const next = { started, status: !started && status === "Connected" ? "Waiting for audio…" : status,
                mic: signal(counters?.mic, previous?.mic), remote: signal(counters?.remote, previous?.remote) };
            setHealth(old => Object.keys(next).every(key => old[key] === next[key]) ? old : next);
            previous = counters;
            pending = false;
            timer = setTimeout(sample, started ? 1800 : 600);
        }
        pc.addEventListener("connectionstatechange", sample);
        document.addEventListener("visibilitychange", sample);
        sample();
        return () => {
            stopped = true;
            clearTimeout(timer);
            pc.removeEventListener("connectionstatechange", sample);
            document.removeEventListener("visibilitychange", sample);
            setHealth(initial);
        };
    }, [active, connection]);
    return active ? health : initial;
}

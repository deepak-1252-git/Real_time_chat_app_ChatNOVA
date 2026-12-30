import { useDialogBack } from "../../hooks/useMobileBack";
import { useMediaAccess } from "../../hooks/useMediaAccess";
import MediaPermission from "../media/MediaPermission";
import { callMedia, hasCallMedia } from "../../android/callMedia";
import { canStartDirectly } from "./permissions";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { Mic } from "lucide-react";
import "./device-check.css";

function stop(stream) {
    stream?.getTracks().forEach(track => track.stop());
}

function deviceError(error, video) {
    const devices = video ? "camera and microphone" : "microphone";
    switch (error?.name) {
        case "NotAllowedError": return "Allow access to your " + devices + " in browser settings, then try again.";
        case "NotFoundError": return "Connect a " + (video ? "camera and a microphone" : "microphone") + " and try again.";
        case "NotReadableError": return "Close any app using your " + devices + " and try again.";
        default: return "Could not open your " + devices + ". Check the device and try again.";
    }
}

function Preview({ stream, video }) {
    const player = useRef(null);
    const meter = useRef(null);
    const [showMeter, setShowMeter] = useState(false);
    useEffect(() => {
        if (player.current) player.current.srcObject = stream;
        let context, timer;
        try {
            context = new AudioContext();
            const source = context.createMediaStreamSource(stream);
            const analyser = context.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            const samples = new Uint8Array(analyser.fftSize);
            const update = () => {
                if (!meter.current) return;
                analyser.getByteTimeDomainData(samples);
                let peak = 0;
                for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
                meter.current.value = peak / 128;
            };
            const running = () => setShowMeter(context.state === "running");
            context.onstatechange = running;
            running();
            context.resume().catch(() => { });
            timer = setInterval(update, 100);
        } catch { setShowMeter(false); }
        return () => {
            clearInterval(timer);
            if (context) {
                context.onstatechange = null;
                context.close().catch(() => { });
            }
        };
    }, [stream]);
    return <div className="device-preview">
        {video && <video ref={player} muted autoPlay playsInline aria-label="Your camera preview" />}
        {showMeter && <label><Mic aria-hidden="true" size={16} /> Microphone level
            <meter ref={meter} min="0" max="1" aria-label="Microphone level" /></label>}
    </div>;
}

export default function CallDeviceCheck({ setup, onCancel, onJoin }) {
    const [fallback, setFallback] = useState(null);
    const join = useEffectEvent(onJoin);
    useEffect(() => {
        const video = setup.type === "video";
        const signal = setup.controller.signal;
        let active = true, owned = null;
        const release = () => {
            active = false;
            stop(owned);
            owned = null;
        };
        async function connect() {
            const granted = await canStartDirectly(video, hasCallMedia && callMedia, navigator.permissions);
            if (!active || signal.aborted) return;
            if (!granted || !navigator.mediaDevices?.getUserMedia) { setFallback(""); return; }
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: { ideal: "user" } } : false });
                if (!active || signal.aborted) { stop(stream); return; }
                owned = stream;
                await join(setup, stream, () => {
                    if (!active || stream.getTracks().some(track => track.readyState !== "live")) {
                        throw new Error("Device disconnected. Try again.");
                    }
                    owned = null;
                });
            } catch (err) {
                if (active) setFallback(owned ? err.message : deviceError(err, video));
                release();
            }
        }
        signal.addEventListener("abort", release);
        connect();
        return () => { signal.removeEventListener("abort", release); release(); };
    }, [setup]);

    if (fallback !== null) return <ManualCheck setup={setup} onCancel={onCancel} onJoin={onJoin} errorText={fallback} />;
    return <Connecting onCancel={onCancel} />;
}

function Connecting({ onCancel }) {
    const dialog = useRef(null);
    useDialogBack(dialog);
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => el.close();
    }, []);
    return <dialog className="device-check" aria-label="Connecting call" ref={dialog}
        onCancel={event => { event.preventDefault(); onCancel(); }}>
        <p role="status">Connecting…</p>
        <footer><button type="button" onClick={onCancel}>Cancel</button></footer>
    </dialog>;
}

function ManualCheck({ setup, onCancel, onJoin, errorText }) {
    const dialog = useRef(null);
    useDialogBack(dialog);
    const owned = useRef(null);
    const [stream, setStream] = useState(null);
    const [phase, setPhase] = useState("idle");
    const [error, setError] = useState(errorText);
    const video = setup.type === "video";
    const { signal } = setup.controller;
    const access = useMediaAccess(video, true);
    const { native, ready, check } = access;
    const attempted = useRef(false);

    useEffect(() => {
        const element = dialog.current;
        const trigger = document.activeElement;
        element.showModal();
        const release = () => { stop(owned.current); owned.current = null; };
        signal.addEventListener("abort", release);
        return () => {
            signal.removeEventListener("abort", release);
            release(); element.close();
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        };
    }, [signal]);

    const enable = useCallback(async () => {
        if (phase !== "idle" || !ready || signal.aborted) return;
        if (!navigator.mediaDevices?.getUserMedia) {
            setError("Open ChatNOVA over HTTPS or localhost in a browser with calling support.");
            return;
        }
        setError(""); setPhase("opening");
        try {
            const next = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: { ideal: "user" } } : false });
            if (signal.aborted || !dialog.current?.open) { stop(next); return; }
            owned.current = next;
            function lost() {
                if (owned.current !== next) return;
                stop(next); owned.current = null; setStream(null);
                setError("Device disconnected. Reconnect it and try again."); setPhase("idle");
            }
            for (const track of next.getTracks()) track.addEventListener("ended", lost, { once: true });
            setStream(next); setPhase("ready");
        } catch (err) {
            if (signal.aborted) return;
            if (native && err.name === "NotAllowedError") {
                await check();
                setError("Check device access in ChatNOVA settings.");
            } else setError(deviceError(err, video));
            setPhase("idle");
        }
    }, [phase, ready, signal, video, native, check]);

    useEffect(() => {
        if (errorText || !native || !ready || attempted.current) return;
        attempted.current = true;
        enable();
    }, [native, ready, enable, errorText]);
    async function join() {
        if (phase !== "ready" || !owned.current) return;
        setPhase("joining"); setError("");
        try {
            await onJoin(setup, stream, () => {
                if (owned.current !== stream || stream.getTracks().some(t => t.readyState !== "live")) {
                    throw new Error("Device disconnected. Try again.");
                }
                owned.current = null; // The active call now owns these tracks.
            });
        } catch (err) {
            if (!signal.aborted) { setError(err.message); setPhase(owned.current ? "ready" : "idle"); }
        }
    }
    return <dialog className="device-check" ref={dialog} aria-labelledby="device-check-title"
        onCancel={e => { e.preventDefault(); onCancel(); }}>
        <h2 id="device-check-title">{video ? "Video" : "Audio"} call with {setup.name}</h2>
        <p>{video ? "Check your camera and microphone before joining." : "Check your microphone before joining."}</p>
        {!ready && <MediaPermission access={access} purpose={video ? "make a video call" : "make a voice call"}/>}
        {stream && <Preview stream={stream} video={video} />}
        {phase === "opening" && <p role="status">Opening devices…</p>}
        {phase === "ready" && <p role="status">{video ? "Camera and microphone ready." : "Microphone ready."}</p>}
        {error && <p role="alert">{error}</p>}
        <footer><button type="button" onClick={onCancel}>{setup.incoming ? "Decline call" : "Cancel"}</button>
            {stream ? <button type="button" className="primary" disabled={phase !== "ready"} onClick={join}>
                {phase === "joining" ? "Connecting…" : setup.incoming ? "Join call" : "Start call"}</button> :
                ready && <button type="button" className="primary" disabled={phase !== "idle"} onClick={enable}>
                    {video ? "Enable camera and microphone" : "Enable microphone"}</button>}</footer>
    </dialog>;
}

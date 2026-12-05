import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import { startVoiceRecording, voiceTime } from "./voiceRecording";

function RecorderDialog({ peer, connected, onSent, onClose }) {
    const dialog = useRef(null);
    const capture = useRef(null);
    const stop = useRef(null);
    const request = useRef(null);
    const preview = useRef("");
    const sendKey = useRef(null);
    const [phase, setPhase] = useState("ready");
    const [elapsed, setElapsed] = useState(0);
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");
    const sending = phase === "sending";

    useEffect(() => {
        const element = dialog.current;
        element.showModal();
        return () => {
            element.close();
            capture.current?.abort();
            request.current?.abort();
            URL.revokeObjectURL(preview.current);
        };
    }, []);

    useEffect(() => {
        function background() {
            if (document.hidden && capture.current) {
                capture.current.abort();
                capture.current = null;
                setPhase("ready");
                setError("Recording stopped when you left this tab. Start again.");
            }
        }
        document.addEventListener("visibilitychange", background);
        return () => document.removeEventListener("visibilitychange", background);
    }, []);

    async function record() {
        if (capture.current) return;
        const abort = new AbortController();
        capture.current = abort;
        setError(""); setElapsed(0); setPhase("starting");
        function failed(message) {
            if (abort.signal.aborted) return;
            capture.current = null;
            setError(message); setPhase("ready");
        }
        try {
            const finish = await startVoiceRecording({
                signal: abort.signal,
                onTick: setElapsed,
                onError: failed,
                onDone(blob) {
                    if (abort.signal.aborted) return;
                    capture.current = null;
                    preview.current = URL.createObjectURL(blob);
                    setDraft(blob);
                    setPhase("preview");
                }
            });
            if (finish && capture.current === abort) {
                stop.current = finish;
                setPhase("recording");
            }
        } catch (err) { failed(err.message || "Could not start the microphone."); }
    }

    async function send() {
        if (!draft || request.current) return;
        const abort = new AbortController();
        request.current = abort;
        setPhase("sending"); setError("");
        sendKey.current ??= Date.now() + "." + crypto.randomUUID();
        const timeout = setTimeout(() => abort.abort(), 45000);
        try {
            const res = await authFetch(import.meta.env.VITE_API_URL + "/api/messages/voice/" + peer + "/" + sendKey.current, {
                method: "POST", headers: { "Content-Type": "audio/wav" }, body: draft, signal: abort.signal
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.message || "Could not send this voice note.");
            if (!abort.signal.aborted) { onSent(body.message); onClose(); }
        } catch (err) {
            setError(err.name === "AbortError" ? "Confirmation timed out. Retry this voice note." : err.message);
            setPhase("preview");
        } finally { clearTimeout(timeout); request.current = null; }
    }

    return <dialog ref={dialog} className="photo-compose voice-compose" aria-labelledby="voice-title"
        onCancel={event => { event.preventDefault(); if (!sending) onClose(); }}>
        <h2 id="voice-title">Voice note</h2>
        {phase === "ready" && <p>Record up to 30 seconds. You can listen before sending.</p>}
        {phase === "starting" && <p role="status">Opening microphone…</p>}
        {phase === "recording" && <p className="voice-clock">Recording <time>{voiceTime(elapsed)} / 0:30</time></p>}
        {draft && <audio controls src={preview.current} aria-label="Preview voice note" />}
        {error && <p role="alert">{error}</p>}
        <footer>
            <button type="button" disabled={sending} onClick={onClose}>{draft || phase === "recording" ? "Discard" : "Cancel"}</button>
            {phase === "ready" && <button type="button" onClick={record}>Start recording</button>}
            {phase === "recording" && <button type="button" onClick={() => stop.current?.()}>Stop recording</button>}
            {draft && <button type="button" disabled={!connected || sending} onClick={send}>{sending ? "Sending…" : "Send voice note"}</button>}
        </footer>
    </dialog>;
}

export function VoiceComposer(props) {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" className="input-action" aria-label="Record a voice note" title="Record a voice note"
            disabled={!props.connected} onClick={() => setOpen(true)}><Mic size={20} /></button>
        {open && <RecorderDialog {...props} onClose={() => setOpen(false)} />}
    </>;
}

import { dragIntent } from "./interactions";
import { useDialogBack } from "../../hooks/useMobileBack";
import { useEffect, useRef, useState } from "react";
import { Mic, LockKeyhole, SendHorizontal, Trash2 } from "lucide-react";
import { startVoiceRecording, voiceTime } from "./voiceRecording";
import { useMediaAccess } from "../../hooks/useMediaAccess";
import MediaPermission from "../media/MediaPermission";

function RecorderDialog({ connected, onQueue, onClose }) {
    const access = useMediaAccess(false, true);
    const dialog = useRef(null);
    useDialogBack(dialog);
    const capture = useRef(null);
    const stop = useRef(null);
    const preview = useRef("");
    const [phase, setPhase] = useState("ready");
    const [elapsed, setElapsed] = useState(0);
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        const element = dialog.current;
        element.showModal();
        return () => {
            element.close();
            capture.current?.abort();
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

    function send() {
        if (!draft) return;
        try { onQueue("voice", draft); onClose(); }
        catch (err) { setError(err.message); }
    }

    return <dialog ref={dialog} className="photo-compose voice-compose" aria-labelledby="voice-title"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <h2 id="voice-title">Voice note</h2>
        {phase === "ready" && <MediaPermission access={access} purpose="record a voice note"/>}
        {phase === "ready" && access.ready && <p>Record up to 30 seconds. You can listen before sending.</p>}
        {phase === "starting" && <p role="status">Opening microphone…</p>}
        {phase === "recording" && <p className="voice-clock">Recording <time>{voiceTime(elapsed)} / 0:30</time></p>}
        {draft && <audio controls src={preview.current} aria-label="Preview voice note" />}
        {error && <p role="alert">{error}</p>}
        <footer>
            <button type="button" onClick={onClose}>{draft || phase === "recording" ? "Discard" : "Cancel"}</button>
            {phase === "ready" && access.ready && <button type="button" onClick={record}>Start recording</button>}
            {phase === "recording" && <button type="button" onClick={() => stop.current?.()}>Stop recording</button>}
            {draft && <button type="button" disabled={!connected} onClick={send}>Send voice note</button>}
        </footer>
    </dialog>;
}

// Tap or keyboard opens the existing accessible preview workflow. A hold
// owns one pointer until sent, cancelled, or explicitly locked.
export function VoiceComposer(props) {
    const access = useMediaAccess(false, true);
    const [open, setOpen] = useState(false);
    const [phase, setPhase] = useState("");
    const [elapsed, setElapsed] = useState(0);
    const [problem, setProblem] = useState("");
    const take = useRef(null);
    const suppress = useRef(false);
    const queue = useRef(props.onQueue);
    useEffect(() => { queue.current = props.onQueue; }, [props.onQueue]);
    function discard() {
        const live = take.current;
        take.current = null;
        clearTimeout(live?.timer);
        live?.abort.abort();
        setPhase("");
    }
    useEffect(() => {
        const hide = () => { if (document.hidden) discard(); };
        document.addEventListener("visibilitychange", hide);
        window.addEventListener("pagehide", discard);
        return () => {
            document.removeEventListener("visibilitychange", hide);
            window.removeEventListener("pagehide", discard);
            discard();
        };
    }, []);
    function send() {
        const live = take.current;
        if (!live || document.hidden) return discard();
        if (!live.blob) {
            if (!live.stop) return discard();
            live.sending = true;
            setPhase("Sending");
            live.stop();
            return;
        }
        try { queue.current("voice", live.blob); discard(); }
        catch (err) { setProblem(err.message); setPhase("Ready"); }
    }
    async function record(live) {
        if (take.current !== live) return;
        suppress.current = true;
        if (!access.ready) { discard(); setOpen(true); return; }
        setPhase("Opening microphone");
        setElapsed(0);
        const fail = message => {
            if (take.current === live) { discard(); setProblem(message); }
        };
        try {
            live.stop = await startVoiceRecording({
                signal: live.abort.signal, onTick: setElapsed, onError: fail,
                onDone(blob) {
                    if (take.current !== live) return;
                    live.blob = blob;
                    if (live.sending) send();
                    else { live.locked = true; setElapsed(30); setPhase("Ready"); }
                }
            });
            if (take.current === live && !live.blob) setPhase(live.locked ? "Locked" : "Recording");
        } catch (err) { fail(err.message || "Microphone unavailable."); }
    }
    function start(e) {
        if (!e.isPrimary || e.button !== 0 || take.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        suppress.current = false;
        setProblem("");
        const live = { id: e.pointerId, x: e.clientX, y: e.clientY, abort: new AbortController() };
        take.current = live;
        live.timer = setTimeout(() => record(live), 220);
    }
    function move(e) {
        const live = take.current;
        if (!live || live.locked || live.sending || live.id !== e.pointerId) return;
        const intent = dragIntent(e.clientX - live.x, e.clientY - live.y, true);
        if (intent === "cancel") { suppress.current = true; discard(); }
        if (intent === "lock" && suppress.current) {
            live.locked = true;
            if (live.stop) setPhase("Locked");
        }
    }
    function finish(e) {
        const live = take.current;
        if (!live || live.id !== e.pointerId || live.locked || live.sending) return;
        if (e.type !== "pointerup") { suppress.current = true; discard(); return; }
        if (!suppress.current || !live.stop) return discard();
        send();
    }
    const locked = phase === "Locked" || phase === "Ready";
    return <>
        <button type="button" className="send-button hold-mic" aria-label="Record a voice note"
            title="Hold to record or tap for preview" disabled={!props.connected}
            onPointerDown={start} onPointerMove={move} onPointerUp={finish} onLostPointerCapture={finish}
            onPointerCancel={finish} onContextMenu={e => e.preventDefault()}
            onClick={e => { if ((!e.detail || !suppress.current) && !take.current) setOpen(true); }}>
            <Mic size={20}/></button>
        {phase && <div className="record-strip">
            <button type="button" aria-label="Cancel recording" onClick={discard}><Trash2 size={18}/></button>
            <span role="status">{phase} · {voiceTime(elapsed)}</span>
            {locked ? <button type="button" aria-label="Send recording" onClick={send}><SendHorizontal size={19}/></button>
                : <small>← Cancel · ↑ <LockKeyhole size={13}/> Lock</small>}
        </div>}
        {problem && <button type="button" className="record-problem" onClick={() => setProblem("")}>{problem} ×</button>}
        {open && <RecorderDialog {...props} onClose={() => setOpen(false)} />}
    </>;
}

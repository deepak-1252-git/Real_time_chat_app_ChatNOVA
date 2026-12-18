import { useMedia } from "../../cache/useMedia";
import PhotoViewer from "../globalcomp/PhotoViewer";
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Image as PhotoIcon, Mic } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import "../../styles/chat-photo.css";
import { voiceTime } from "./voiceRecording";
import PhotoEditor from "../media/PhotoEditor";
import { sendAttachment, validPhoto } from "../media/transfer";
import VoicePlayer from "./VoicePlayer";

const endpoint = import.meta.env.VITE_API_URL + "/api/messages/photos/";
export function PhotoComposer({ peer, connected, onSent }) {
    const picker = useRef(null);
    const dialog = useRef(null);
    const editor = useRef(null);
    const key = useRef(null);
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const request = useRef(null);
    useEffect(() => () => request.current?.abort(), []);
    useEffect(() => {
        if (!draft) return;
        const el = dialog.current;
        el.showModal();
        return () => el.close();
    }, [draft]);
    function choose(e) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        setError("");
        if (!validPhoto(file)) {
            setError("Choose a JPEG or PNG up to 10 MB."); return;
        }
        key.current = null;
        setDraft(file);
    }
    async function send() {
        if (!draft || request.current) return;
        const abort = new AbortController();
        request.current = abort; setBusy(true); setError("");
        const timer = setTimeout(() => abort.abort(), 90000);
        try {
            const photo = await editor.current.exportPhoto();
            key.current ??= Date.now() + "." + crypto.randomUUID();
            const data = await sendAttachment("photo", peer, key.current, photo, abort.signal);
            if (abort.signal.aborted) return;
            onSent(data.message);
            setDraft(null);
        } catch (err) {
            setError(err.name === "AbortError" ? "Confirmation timed out. Retry this photo." : err.message || "Could not send photo.");
        } finally { clearTimeout(timer); request.current = null; setBusy(false); }
    }
    return <>
        <input hidden type="file" accept="image/jpeg,image/png" aria-label="Choose photo file" ref={picker} onChange={choose} />
        <button type="button" className="input-action" disabled={!connected} aria-label="Attach photo" title="Attach photo"
            onClick={() => picker.current?.click()}><ImagePlus size={20} /></button>
        {error && !draft && <span className="photo-input-error" role="alert">{error} <button type="button" onClick={() => setError("")}>Dismiss</button></span>}
        {draft && <dialog ref={dialog} className="photo-compose" aria-labelledby="compose-photo-title"
            onCancel={event => { event.preventDefault(); if (!busy) { setDraft(null); setError(""); } }}>
            <h2 id="compose-photo-title">Send photo</h2>
            <PhotoEditor file={draft} disabled={busy} ref={editor} onEdit={() => { key.current = null; setError(""); }}/>
            <p>This photo expires with the chat message after 24 hours.</p>
            {error && <p role="alert">{error}</p>}
            <footer><button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
                <button type="button" disabled={busy || !connected} onClick={send}>{busy ? "Sending…" : "Send photo"}</button></footer>
        </dialog>}
    </>;
}

function VisibleAttachment({ peer, id, voiceMs }) {
    const resource = voiceMs ? import.meta.env.VITE_API_URL + "/api/messages/voice/" : endpoint;
    const { url, blob, busy, error, open } = useMedia(["media", "chat", String(peer), id],
        signal => authFetch(resource + id, { signal, cache: "no-store" }));
    if (error && !busy) return <button type="button" onClick={open}>Unavailable · Retry</button>;
    if (!url) return <AttachmentPlaceholder voiceMs={voiceMs}/>;
    return voiceMs ? <VoicePlayer blob={blob} url={url} duration={voiceMs / 1000}/>
        : <PhotoViewer src={url} alt="Shared chat photo" />;
}

function AttachmentPlaceholder({ voiceMs }) {
    return <span className="attachment-placeholder" role="status">
        {voiceMs ? <><Mic size={18}/>{voiceTime(Math.ceil(voiceMs / 1000))}</> : <><PhotoIcon size={20}/> Photo</>}
    </span>;
}

export function ChatAttachment(props) {
    const box = useRef(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const node = box.current;
        if (!window.IntersectionObserver) { setVisible(true); return; }
        const observer = new IntersectionObserver(([entry]) => {
            // Keep the playing note and an open full-screen viewer mounted.
            if (!entry.isIntersecting && (node.querySelector("dialog[open]") || node.querySelector("audio")?.paused === false)) return;
            setVisible(entry.isIntersecting);
        }, { root: node.closest(".message-list") });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    return <div ref={box} className={"chat-photo " + (props.voiceMs ? "inline-voice" : "inline-photo")}>
        {visible ? <VisibleAttachment {...props}/> : <AttachmentPlaceholder voiceMs={props.voiceMs}/>}
    </div>;
}

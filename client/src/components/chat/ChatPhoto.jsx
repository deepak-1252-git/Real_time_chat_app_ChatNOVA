import PhotoViewer from "../globalcomp/PhotoViewer";
import { useEffect, useRef, useState } from "react";
import { Mic, ImagePlus, Image as PhotoIcon } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import "../../styles/chat-photo.css";
import { voiceTime } from "./voiceRecording";

const endpoint = import.meta.env.VITE_API_URL + "/api/messages/photos/";
async function readError(response, fallback = "Photo unavailable.") {
    const body = await response.json().catch(() => ({}));
    return typeof body.message === "string" ? body.message : fallback;
}

export function PhotoComposer({ peer, connected, onSent }) {
    const picker = useRef(null);
    const dialog = useRef(null);
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const request = useRef(null);
    useEffect(() => () => request.current?.abort(), []);
    useEffect(() => {
        if (!draft) return;
        const el = dialog.current;
        el.showModal();
        return () => { el.close(); URL.revokeObjectURL(draft.preview); };
    }, [draft]);
    function choose(e) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        setError("");
        if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 3 * 1024 * 1024) {
            setError("Choose a JPEG or PNG up to 3 MiB."); return;
        }
        setDraft({ file, preview: URL.createObjectURL(file), key: Date.now() + "." + crypto.randomUUID() });
    }
    async function send() {
        if (!draft || request.current) return;
        const abort = new AbortController();
        request.current = abort; setBusy(true); setError("");
        const timer = setTimeout(() => abort.abort(), 45000);
        try {
            const res = await authFetch(endpoint + peer + "/" + draft.key, {
                method: "POST", headers: { "Content-Type": draft.file.type }, body: draft.file, signal: abort.signal
            });
            if (!res.ok) throw new Error(await readError(res));
            const data = await res.json();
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
            <img src={draft.preview} alt="Selected photo preview" />
            <p>This photo expires with the chat message after 24 hours.</p>
            {error && <p role="alert">{error}</p>}
            <footer><button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
                <button type="button" disabled={busy || !connected} onClick={send}>{busy ? "Sending…" : "Send photo"}</button></footer>
        </dialog>}
    </>;
}

export function ChatAttachment({ id, voiceMs }) {
    const resource = voiceMs ? import.meta.env.VITE_API_URL + "/api/messages/voice/" : endpoint;
    const openLabel = voiceMs ? "Load voice note · " + voiceTime(Math.ceil(voiceMs / 1000)) : "View photo";
    const Icon = voiceMs ? Mic : PhotoIcon;
    const [url, setUrl] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const request = useRef(null);
    useEffect(() => () => request.current?.abort(), []);
    useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
    async function open() {
        if (request.current) return;
        const abort = new AbortController();
        request.current = abort; setBusy(true); setError("");
        try {
            const res = await authFetch(resource + id, { signal: abort.signal, cache: "no-store" });
            if (!res.ok) throw new Error(await readError(res, "Attachment unavailable."));
            const blob = await res.blob();
            if (!abort.signal.aborted) setUrl(URL.createObjectURL(blob));
        } catch (err) { if (!abort.signal.aborted) setError(err.message || "Could not open attachment."); }
        finally { request.current = null; setBusy(false); }
    }
    return <div className="chat-photo">
        {url && (voiceMs ? <audio controls src={url} aria-label="Shared voice note" /> : <PhotoViewer src={url} alt="Shared chat photo" />)}
        {!url && <button type="button" disabled={busy} onClick={open}>
            <Icon size={18} aria-hidden="true" />{busy ? "Loading…" : openLabel}</button>}
        {error && <span role="alert">{error}</span>}
    </div>;
}

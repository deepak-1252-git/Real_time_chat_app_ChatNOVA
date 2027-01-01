import { useMedia } from "../../cache/useMedia";
import PhotoViewer from "../globalcomp/PhotoViewer";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Camera, Image as PhotoIcon, Mic } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import "../../styles/chat-photo.css";
import { voiceTime } from "./voiceRecording";
import PhotoEditor from "../media/PhotoEditor";
import Modal from "../media/Modal";
import { generation } from "../../cache/client";
import { validPhoto } from "../media/transfer";
import { PhotoDialog } from "../media/PhotoDialog";
import "../../styles/camera.css";
import SaveMedia from "../media/SaveMedia";
import { stickerIds } from "./interactions";
import VoicePlayer from "./VoicePlayer";

const LiveCamera = lazy(() => import("../media/LiveCamera"));
const ChatStudio = lazy(() => import("../media/PhotoStudio"));

const endpoint = import.meta.env.VITE_API_URL + "/api/messages/photos/";
export function PhotoComposer({ connected, onQueue }) {
    const picker = useRef(null);
    const galleryFilter = useRef("Normal");
    const [camera, setCamera] = useState(false);
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");
    const cameraError = useCallback(message => { setError(message); }, []);
    function choose(e) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        setError("");
        if (!validPhoto(file)) {
            setError("Choose a JPEG or PNG up to 10 MB."); return;
        }
        setDraft({ file, filter: galleryFilter.current });
    }
    function openGallery(filter = "Normal") {
        galleryFilter.current = filter;
        setCamera(false); setError("");
        picker.current.click();
    }
    function capture(file, { filter, tool }) {
        setCamera(false); setDraft({ file, filter, tool });
    }
    return <>
        <input hidden type="file" accept="image/jpeg,image/png" aria-label="Choose photo file" ref={picker} onChange={choose} />
        <button type="button" className="input-action" disabled={!connected} onClick={() => { setError(""); setCamera(true); }}
            aria-label="Take a photo" title="Take a photo"><Camera size={20}/></button>
        {camera && <PhotoDialog className="camera-dialog" title="Camera" label="Camera" closeLabel="Close camera"
            onDismiss={() => { setCamera(false); setError(""); }}>
            {error ? <div className="camera-recovery"><p role="alert">{error}</p>
                <button type="button" onClick={() => openGallery()}>Choose from gallery</button>
                <button type="button" onClick={() => setError("")}>Retry camera</button></div> : <Suspense fallback={<p role="status">Opening camera…</p>}>
                <LiveCamera onPhoto={capture} onGallery={openGallery} onClose={() => setCamera(false)} onError={cameraError}/>
            </Suspense>}
        </PhotoDialog>}
        {!camera && error && !draft && <span className="photo-input-error" role="alert">{error} <button type="button" onClick={() => setError("")}>Dismiss</button></span>}
        {draft && (draft.tool === "text" || draft.tool === "draw" ?
            <Suspense fallback={<span role="status">Opening editor…</span>}>
                <ChatStudio kind="chat" initialPhoto={draft.file} initialFilter={draft.filter} initialTool={draft.tool}
                    onEdited={file => setDraft({ file })} onClose={() => setDraft({ ...draft, tool: "crop" })}/>
            </Suspense> :
            <SendPhotoDialog file={draft.file} initialFilter={draft.filter} connected={connected}
                onClose={() => setDraft(null)} onQueue={blob => { onQueue("photo", blob); setDraft(null); }}/>)}
    </>;
}

export function SendPhotoDialog({ file, initialFilter, recipient, connected, onQueue, onClose }) {
    const editor = useRef(null);
    const draft = useRef({});
    const request = useRef(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

    async function send() {
        if (!connected || request.current) return;
        const abort = new AbortController();
        const session = generation();
        request.current = abort;
        setBusy(true);
        setError("");
        const timer = setTimeout(() => abort.abort(), 90000);
        try {
            draft.current.photo ??= await editor.current.exportPhoto();
            abort.signal.throwIfAborted();
            if (generation() !== session) return;
            onQueue(draft.current.photo);
        } catch (err) {
            if (request.current === abort) setError(err.name === "AbortError" ? "Confirmation timed out. Retry this photo."
                : err.message || "Could not send photo.");
        } finally {
            clearTimeout(timer);
            if (request.current === abort) { request.current = null; setBusy(false); }
        }
    }
    const title = recipient ? "Send photo to " + recipient : "Send photo";
    return <Modal className="photo-compose" label={title} onDismiss={() => !busy && onClose()}>
        <h2>{title}</h2>
        <PhotoEditor file={file} initialFilter={initialFilter} disabled={busy} ref={editor} onEdit={() => { draft.current = {}; setError(""); }}/>
        <p>This photo expires with the chat message after 72 hours.</p>
        {!connected && <p role="status">Reconnect to send this photo.</p>}
        {error && <p role="alert">{error}</p>}
        <footer>
            <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" disabled={busy || !connected} onClick={send}>{busy ? "Preparing…" : "Send photo"}</button>
        </footer>
    </Modal>;
}

// Use the same authenticated request and cache entry for playback and saving.
function useChatMedia({ peer, id, voiceMs, thread, stickerId }) {
    const resource = voiceMs ? import.meta.env.VITE_API_URL + "/api/messages/voice/" : endpoint;
    const path = thread ? (import.meta.env.VITE_API_URL || "") + "/api/groups/" + thread.id + "/messages/" + id + "/attachment" : resource + id;
    const key = thread ? ["media", "group", thread.id, thread.membership, id] : ["media", "chat", String(peer), id];
    const local = stickerIds.includes(stickerId);
    return useMedia(local ? ["media", "sticker", stickerId] : key, signal => local
        ? fetch("/stickers/" + stickerId + ".webp", { signal })
        : authFetch(path, { signal, cache: "no-store" }));
}

export function SaveAttachment({ message, peer, thread, onDone }) {
    const { blob, error, open, busy } = useChatMedia({
        peer, thread, id: message._id || message.id,
        voiceMs: message.voiceMs, stickerId: message.stickerId
    });
    return <SaveMedia blob={blob} retry={error && !busy ? open : null} onDone={onDone}/>;
}

function VisibleAttachment(props) {
    const { voiceMs, sticker } = props;
    const { url, blob, busy, error, open } = useChatMedia(props);
    if (error && !busy) return <button type="button" onClick={open}>Unavailable · Retry</button>;
    if (!url) return <AttachmentPlaceholder voiceMs={voiceMs}/>;
    return voiceMs ? <VoicePlayer blob={blob} url={url} duration={voiceMs / 1000}/>
        : <PhotoViewer src={url} saveBlob={blob} alt={sticker ? "Shared sticker" : "Shared chat photo"} />;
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
    return <div ref={box} data-sticker={props.sticker} className={"chat-photo " + (props.voiceMs ? "inline-voice" : "inline-photo")}>
        {visible ? <VisibleAttachment {...props}/> : <AttachmentPlaceholder voiceMs={props.voiceMs}/>}
    </div>;
}

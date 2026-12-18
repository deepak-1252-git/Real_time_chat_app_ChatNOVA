import { useEffect, useRef, useState } from "react";
import "../../styles/audience.css";
import PhotoEditor from "../media/PhotoEditor";
import { stage, validPhoto } from "../media/transfer";
import { postsApi } from "./postsApi";

export default function PostComposer({ onPublished, onClose }) {
    const [file, setFile] = useState(null);
    const editor = useRef(null);
    const [alt, setAlt] = useState("");
    const [caption, setCaption] = useState("");
    const audience = "everyone";
    const [commentsEnabled, setCommentsEnabled] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const key = useRef(null);
    const pending = useRef(null);

    useEffect(() => () => pending.current?.abort(), []);
    function resetUpload() {
        key.current = null; setError("");
    }

    function choose(event) {
        const chosen = event.target.files?.[0];
        resetUpload();
        if (chosen && !validPhoto(chosen)) {
            event.target.value = "";
            setFile(null);
            setError("Choose a JPEG or PNG up to 10 MB.");
            return;
        }
        setFile(chosen || null);
    }
    async function publish(event) {
        event.preventDefault();
        if (!file || !alt.trim() || pending.current) return;
        const ctrl = new AbortController();
        pending.current = ctrl;
        setBusy(true); setError("");
        const timeout = setTimeout(() => ctrl.abort(), 90000);
        try {
            const photo = await editor.current.exportPhoto();
            key.current ??= crypto.randomUUID();
            const id = key.current;
            const assetId = await stage("post", id, photo, ctrl.signal);
            const fields = { alt, caption, audience, ...(!commentsEnabled && { commentsEnabled: "false" }) };
            const options = { method: "POST", signal: ctrl.signal };
            if (assetId) {
                options.headers = { "Content-Type": "application/json" };
                options.body = JSON.stringify({ assetId, ...fields });
            } else {
                options.body = new FormData();
                options.body.set("photo", photo, "photo.jpg");
                for (const [name, value] of Object.entries(fields)) options.body.set(name, value);
            }
            const response = await postsApi(id, options);
            onPublished((await response.json()).id);
        } catch (err) {
            const unknown = !err.status || err.status >= 500;
            setUncertain(unknown || uncertain);
            setError(unknown ? "Publish confirmation unavailable. Retry to check it." : err.message);
        } finally {
            clearTimeout(timeout); pending.current = null; setBusy(false);
        }
    }
    return <form className="post-compose" onSubmit={publish}>
        <fieldset disabled={busy || uncertain}>
            <label>Photo (JPEG or PNG, up to 10 MB)<input type="file" accept="image/jpeg,image/png" required onChange={choose} /></label>
            {file && <PhotoEditor file={file} ref={editor} disabled={busy || uncertain} onEdit={resetUpload}/>}
            <label>Photo description<input type="text" value={alt} required maxLength={160} onChange={e => setAlt(e.target.value)} /></label>
            <label>Caption (optional)<textarea rows="2" maxLength={500} value={caption} onChange={e => setCaption(e.target.value)} /></label>
            <p className="audience-note">Everyone signed in to ChatNOVA can see this post, except blocked accounts.</p>
            <label>Comments<select value={String(commentsEnabled)} onChange={e => setCommentsEnabled(e.target.value === "true")}>
                <option value="true">Allow comments</option><option value="false">Turn off comments</option>
            </select></label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="post-actions"><button type="submit" disabled={busy || !file || !alt.trim()}>
            {busy ? "Publishing…" : uncertain ? "Retry publish" : "Publish post"}</button>
            <button type="button" disabled={busy} onClick={onClose}>Discard draft</button></div>
    </form>;
}

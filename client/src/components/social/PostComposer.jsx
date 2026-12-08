import { useEffect, useRef, useState } from "react";
import { postsApi, storiesApi } from "./postsApi";

export default function PostComposer({ onPublished, onClose, story = false }) {
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState("");
    const [alt, setAlt] = useState("");
    const [caption, setCaption] = useState("");
    const [audience, setAudience] = useState("");
    const [commentsEnabled, setCommentsEnabled] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [key] = useState(() => crypto.randomUUID());
    const storyKey = useRef(null);
    const pending = useRef(null);

    useEffect(() => () => pending.current?.abort(), []);
    useEffect(() => {
        if (!file) { setPreview(""); return; }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    function choose(event) {
        const chosen = event.target.files?.[0];
        setError("");
        if (chosen && (!["image/jpeg", "image/png"].includes(chosen.type) || chosen.size === 0 || chosen.size > 3 * 1024 * 1024)) {
            event.target.value = "";
            setFile(null);
            setError("Choose a JPEG or PNG up to 3 MiB.");
            return;
        }
        setFile(chosen || null);
    }
    async function publish(event) {
        event.preventDefault();
        if (!file || !audience || !alt.trim() || pending.current) return;
        const ctrl = new AbortController();
        pending.current = ctrl;
        setBusy(true); setError("");
        const form = new FormData();
        form.set("photo", file); form.set("alt", alt); form.set("caption", caption); form.set("audience", audience);
        if (!commentsEnabled) form.set("commentsEnabled", "false");
        const timeout = setTimeout(() => ctrl.abort(), 45000);
        try {
            let response;
            if (story) {
                if (!storyKey.current) {
                    const issued = await storiesApi("publish-key", { method: "POST", signal: ctrl.signal });
                    storyKey.current = (await issued.json()).key;
                }
                response = await storiesApi(storyKey.current, { method: "POST", body: form, signal: ctrl.signal });
            } else {
                response = await postsApi(key, { method: "POST", body: form, signal: ctrl.signal });
            }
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
            <label>Photo (JPEG or PNG, up to 3 MiB)<input type="file" accept="image/jpeg,image/png" required onChange={choose} /></label>
            {preview && <img className="post-preview" src={preview} alt={alt || "Selected photo preview"} />}
            <label>Photo description<input type="text" value={alt} required maxLength={160} onChange={e => setAlt(e.target.value)} /></label>
            <label>Caption (optional)<textarea rows="2" maxLength={500} value={caption} onChange={e => setCaption(e.target.value)} /></label>
            <label>{story ? "Story audience" : "Post audience"}<select required value={audience} onChange={e => setAudience(e.target.value)}>
                <option value="">Choose audience</option><option value="self">Only me</option><option value="followers">Approved followers</option>
            </select></label>
            {!story && <label>Comments<select value={String(commentsEnabled)} onChange={e => setCommentsEnabled(e.target.value === "true")}>
                <option value="true">Allow comments</option><option value="false">Turn off comments</option>
            </select></label>}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="post-actions"><button type="submit" disabled={busy || !file || !audience || !alt.trim()}>
            {busy ? "Publishing…" : uncertain ? "Retry publish" : story ? "Publish story" : "Publish post"}</button>
            <button type="button" disabled={busy} onClick={onClose}>Discard draft</button></div>
    </form>;
}

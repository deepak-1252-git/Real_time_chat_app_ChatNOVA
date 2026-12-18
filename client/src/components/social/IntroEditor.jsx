import { usePrivateRead } from "./usePrivateRead";
import { cache, generation } from "../../cache/client";
import { useId, useState } from "react";
import { socialProfile } from "./api";
import "../../styles/social-intro.css";

export default function IntroEditor() {
    const fieldId = useId();
    const [read, retry] = usePrivateRead(["intro", "me"], signal => socialProfile("me", { signal }));
    const [draft, setDraft] = useState(null);
    const saved = draft?.base || read?.value;
    const intro = draft?.intro ?? saved?.intro ?? "";
    const audience = draft?.audience ?? saved?.audience ?? "self";
    const edit = changes => setDraft({ base: saved, intro, audience, ...changes });
    const [busy, setBusy] = useState(false);
    const [conflict, setConflict] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    async function save(event) {
        event.preventDefault();
        if (!saved || busy || conflict) return;
        const session = generation();
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const data = await socialProfile("me", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ intro, audience, revision: saved.revision })
            });
            if (generation() !== session) return;
            cache.cancelQueries({ queryKey: ["intro", "me"] });
            cache.setQueryData(["intro", "me"], data);
            cache.setQueryData(["profile", "me"], prev => prev ? {
                ...prev,
                intro: data.intro || "",
                introAudience: data.audience || "self"
            } : prev);
            setDraft(null);
            setNotice("Social intro saved.");
        } catch (err) {
            setConflict(err.status === 409);
            setError(err.message);
        } finally { setBusy(false); }
    }

    return <form className="social-intro-editor" onSubmit={save}>
        {!saved && !read && <p role="status">Loading your intro…</p>}
        {(error || read?.message) && <p role="alert">{error || read?.message}</p>}
        {(read?.message || conflict) && !busy && <button type="button" onClick={async () => {
            setBusy(true);
            const result = await retry();
            if (result.isSuccess) { setDraft(null); setConflict(false); setError(""); }
            setBusy(false);
        }}>
            {conflict ? "Reload saved version" : "Try again"}</button>}
        {saved && <fieldset disabled={busy || conflict}>
            <label htmlFor={fieldId}>Social intro</label>
            <textarea id={fieldId} value={intro} maxLength={240} rows={3}
                onChange={e => { edit({ intro: e.target.value }); setNotice(""); }} />
            <small>{intro.length}/240</small>
            <label htmlFor={fieldId + "-audience"}>Who can read this intro?</label>
            <select id={fieldId + "-audience"} value={audience}
                onChange={e => { edit({ audience: e.target.value }); setNotice(""); }}>
                <option value="self">Only me</option>
                <option value="everyone">Everyone signed in</option>
            </select>
            <button type="submit" disabled={intro.trim() === saved.intro && audience === saved.audience}>
                {busy ? "Saving…" : "Save intro"}</button>
        </fieldset>}
        {notice && <p role="status">{notice}</p>}
    </form>;
}

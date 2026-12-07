import { useEffect, useId, useState } from "react";
import { socialProfile } from "./api";
import "../../styles/social-intro.css";

export default function IntroEditor() {
    const fieldId = useId();
    const [saved, setSaved] = useState(null);
    const [intro, setIntro] = useState("");
    const [audience, setAudience] = useState("self");
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState(false);
    const [conflict, setConflict] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        setBusy(true);
        setError("");
        socialProfile("me", { signal: controller.signal }).then(data => {
            if (controller.signal.aborted) return;
            setSaved(data);
            setIntro(data.intro);
            setAudience(data.audience);
            setConflict(false);
        }).catch(err => { if (!controller.signal.aborted) setError(err.message); })
          .finally(() => { if (!controller.signal.aborted) setBusy(false); });
        return () => controller.abort();
    }, [attempt]);

    async function save(event) {
        event.preventDefault();
        if (!saved || busy || conflict) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const data = await socialProfile("me", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ intro, audience, revision: saved.revision })
            });
            setSaved(data);
            setIntro(data.intro);
            setAudience(data.audience);
            setNotice("Social intro saved.");
        } catch (err) {
            setConflict(err.status === 409);
            setError(err.message);
        } finally { setBusy(false); }
    }

    return <form className="social-intro-editor" onSubmit={save}>
        {busy && !saved && <p role="status">Loading your intro…</p>}
        {error && <p role="alert">{error}</p>}
        {(!saved || conflict) && !busy && <button type="button" onClick={() => setAttempt(n => n + 1)}>
            {conflict ? "Reload saved version" : "Try again"}</button>}
        {saved && <fieldset disabled={busy || conflict}>
            <label htmlFor={fieldId}>Social intro</label>
            <textarea id={fieldId} value={intro} maxLength={240} rows={3}
                onChange={e => { setIntro(e.target.value); setNotice(""); }} />
            <small>{intro.length}/240</small>
            <label htmlFor={fieldId + "-audience"}>Who can read this intro?</label>
            <select id={fieldId + "-audience"} value={audience}
                onChange={e => { setAudience(e.target.value); setNotice(""); }}>
                <option value="self">Only me</option>
                <option value="followers">Approved followers</option>
            </select>
            <button type="submit" disabled={intro.trim() === saved.intro && audience === saved.audience}>
                {busy ? "Saving…" : "Save intro"}</button>
        </fieldset>}
        {notice && <p role="status">{notice}</p>}
    </form>;
}

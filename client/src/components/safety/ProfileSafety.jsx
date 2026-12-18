import { useState } from "react";
import { publishSafetyChange, safetyRequest } from "./safetyApi";
import "../../styles/safety.css";

export default function ProfileSafety({ user, onClose, reportOnly = false, initialMode = "", onCancel }) {
    const [mode, setMode] = useState(initialMode);
    const [reason, setReason] = useState("spam");
    const [details, setDetails] = useState("");
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    function choose(value) { setMode(value); setNotice(""); }
    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setNotice("");
        try {
            if (mode === "block") {
                await safetyRequest("blocks/" + user.userId, "PUT");
                publishSafetyChange(user.userId);
                onClose?.();
            } else {
                const { receipt } = await safetyRequest("reports/" + user.userId, "POST", { reason, details });
                setMode("");
                setDetails("");
                setNotice("Report received. Reference " + receipt);
            }
        } catch (error) { setNotice(error.message); }
        finally { setBusy(false); }
    }
    return <div className="peer-safety">
        {!mode && initialMode ? <button type="button" onClick={onCancel}>Done</button> : !mode ? <div className="safety-buttons">
            {!reportOnly && <button type="button" onClick={() => choose("block")}>Block account</button>}
            <button type="button" onClick={() => choose("report")}>Report account</button>
        </div> : <form onSubmit={submit}>
            {mode === "block" ? <p>Block <strong>{user.username}</strong>? This removes your connection or pending request, stops messages and calls, and hides posts and stories from each other. You can unblock in Settings.</p> : <>
                <p>Your report shares the account, reason and details you enter.</p>
                <label>Report reason<select value={reason} onChange={e => setReason(e.target.value)}>
                    <option value="spam">Spam</option><option value="harassment">Harassment</option>
                    <option value="impersonation">Impersonation</option><option value="other">Other</option>
                </select></label>
                <label>Additional details (optional)<textarea maxLength={500} rows={3} value={details}
                    onChange={e => setDetails(e.target.value)} /></label>
            </>}
            <div className="safety-buttons"><button type="button" disabled={busy} onClick={onCancel || (() => choose(""))}>Cancel</button>
                <button type="submit" disabled={busy}>{busy ? "Saving…" : mode === "block" ? "Confirm block" : "Submit report"}</button></div>
        </form>}
        {notice && <p role="status">{notice}</p>}
    </div>;
}

import { useEffect, useRef, useState } from "react";
import { safetyRequest } from "./safetyApi";
import "../../styles/message-report.css";

export default function MessageReportDialog({ message, onClose }) {
    const dialog = useRef(null);
    const [reason, setReason] = useState("spam");
    const [details, setDetails] = useState("");
    const [busy, setBusy] = useState(false);
    const [receipt, setReceipt] = useState("");
    const [error, setError] = useState("");
    const done = useRef(null);
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => el.close();
    }, []);
    useEffect(() => { if (receipt) done.current?.focus(); }, [receipt]);

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true); setError("");
        try {
            const result = await safetyRequest("messages/" + message._id + "/reports", "POST", { reason, details });
            setReceipt(result.receipt);
        } catch (err) { setError(err.message || "Could not submit the report."); }
        finally { setBusy(false); }
    }
    return <dialog ref={dialog} className="message-report-dialog" aria-labelledby="message-report-heading"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <h2 id="message-report-heading">{receipt ? "Report received" : "Report message"}</h2>
        {receipt ? <>
            <p role="status">Reference <strong>{receipt}</strong></p>
            <button type="button" ref={done} onClick={onClose}>Done</button></> :
            <form onSubmit={submit}>
                <p>Your report includes both account IDs, the send time, the excerpt below and your feedback. It is scheduled for deletion after 7 days.</p>
                <blockquote>{Array.from(message.message).slice(0, 280).join("")}</blockquote>
                <label>Report reason<select value={reason} onChange={e => setReason(e.target.value)}>
                    <option value="spam">Spam</option>
                    <option value="harassment">Harassment</option>
                    <option value="impersonation">Impersonation</option>
                    <option value="other">Other</option>
                </select>
                </label>
                <label>Additional details (optional)<textarea rows={3} maxLength={500}
                    value={details} onChange={e => setDetails(e.target.value)} />
                </label>
                {error && <p role="alert">{error}</p>}
                <div>
                    <button type="button" onClick={onClose}>Close</button>
                    <button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit report"}</button>
                </div>
            </form>}
    </dialog>;
}

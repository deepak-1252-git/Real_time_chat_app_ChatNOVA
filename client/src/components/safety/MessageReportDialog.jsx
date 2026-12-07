import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { safetyRequest } from "./safetyApi";
import "../../styles/message-report.css";

export default function MessageReportDialog({ message, onClose, submitGroupReport, submitCommentReport }) {
    const dialog = useRef(null);
    const [reason, setReason] = useState("spam");
    const [details, setDetails] = useState("");
    const [busy, setBusy] = useState(false);
    const [receipt, setReceipt] = useState("");
    const [error, setError] = useState("");
    const done = useRef(null);
    const request = useRef(null);
    const heading = useId();
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => { el.close(); request.current?.abort(); };
    }, []);
    useEffect(() => { if (receipt) done.current?.focus(); }, [receipt]);

    async function submit(event) {
        event.preventDefault();
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true); setError("");
        const timeout = setTimeout(() => controller.abort(), 20000);
        try {
            const feedback = { reason, details };
            const submitReport = submitCommentReport || submitGroupReport;
            const result = submitReport
                ? await submitReport(feedback, controller.signal)
                : await safetyRequest("messages/" + message._id + "/reports", "POST", feedback, controller.signal);
            if (!controller.signal.aborted) setReceipt(result.receipt);
        } catch (err) {
            setError(controller.signal.aborted ? "Confirmation timed out. Retry to get your receipt." : err.message || "Could not submit the report.");
        } finally { clearTimeout(timeout); request.current = null; setBusy(false); }
    }
    return createPortal(<dialog ref={dialog} className="message-report-dialog" aria-labelledby={heading}
        onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
        <h2 id={heading}>{receipt ? "Report received" : submitCommentReport ? "Report comment" : "Report message"}</h2>
        {receipt ? <>
            <p role="status">Reference <strong>{receipt}</strong></p>
            <p>Check its status in Settings → My reports.</p>
            <button type="button" ref={done} onClick={onClose}>Done</button></> :
            <form onSubmit={submit}>
                <p>{submitCommentReport
                    ? "Your report includes the post and comment IDs, both account IDs, the comment time, the excerpt below and your feedback."
                    : submitGroupReport
                    ? "Your report includes the group and message IDs, both account IDs, the send time, the excerpt below and your feedback."
                    : "Your report includes both account IDs, the send time, the excerpt below and your feedback."} It is scheduled for deletion after 7 days.</p>
                <blockquote>{Array.from(submitCommentReport || submitGroupReport ? message.text : message.message).slice(0, 280).join("")}</blockquote>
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
    </dialog>, document.body);
}

import { useDialogBack } from "../../hooks/useMobileBack";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { contentReportReasons } from "./reportSource";
import { safetyRequest } from "./safetyApi";
import "../../styles/message-report.css";

const reportCopy = {
    direct: ["Report message", "Your report includes both account IDs, the send time, the excerpt below and your feedback."],
    group: ["Report message", "Your report includes the group and message IDs, both account IDs, the send time, the excerpt below and your feedback."],
    comment: ["Report comment", "Your report includes the post and comment IDs, both account IDs, the comment time, the excerpt below and your feedback."],
    story: ["Report story", "Moderators will receive a copy of this photo, description and caption, the story ID and time, both account IDs, and your feedback. The report can be reviewed after the story expires."],
    post: ["Report post", "Moderators will receive the photo, its description and caption, the post ID and time, both account IDs, and your feedback."]
};

export default function ReportDialog({ message, source = "direct", onReport, onClose, children }) {
    const [title, disclosure] = reportCopy[source];
    const dialog = useRef(null);
    useDialogBack(dialog);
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
            const result = onReport
                ? await onReport(feedback, controller.signal)
                : await safetyRequest("messages/" + message._id + "/reports", "POST", feedback, controller.signal);
            if (!controller.signal.aborted) setReceipt(result.receipt);
        } catch (err) {
            setError(controller.signal.aborted ? "Confirmation timed out. Retry to get your receipt." : err.message || "Could not submit the report.");
        } finally { clearTimeout(timeout); request.current = null; setBusy(false); }
    }
    return createPortal(<dialog ref={dialog} className="message-report-dialog" aria-labelledby={heading}
        onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
        <h2 id={heading}>{receipt ? "Report received" : title}</h2>
        {receipt ? <>
            <p role="status">Reference <strong>{receipt}</strong></p>
            <p>Check its status in Settings → My reports.</p>
            <button type="button" ref={done} onClick={onClose}>Done</button></> :
            <form onSubmit={submit}>
                <p>{disclosure} {(source === "direct" || source === "group") && (message.photo || message.voiceMs) ?
                    "A copy of this attachment will also be sent to moderators, even if the original later expires. " : ""}It is scheduled for deletion after 7 days.</p>
                {children ?? <blockquote>{Array.from(source === "direct" ? message.message : message.text).slice(0, 280).join("")}</blockquote>}
                <label>Report reason<select value={reason} onChange={e => setReason(e.target.value)}>
                    {Object.entries(contentReportReasons).map(([value, label]) =>
                        <option key={value} value={value}>{label}</option>)}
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

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { safetyRequest } from "./safetyApi";
import "../../styles/my-reports.css";

const statuses = { received: "Received", in_review: "In review", reviewed: "Reviewed" };
const outcomes = { violation: "Policy violation found", no_violation: "No violation found", insufficient_context: "Insufficient context" };
const reasons = { harassment: "Harassment", impersonation: "Impersonation", spam: "Spam", other: "Other" };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Time({ value }) {
    return <time dateTime={value}>{date.format(new Date(value))}</time>;
}

export default function MyReports({ onClose }) {
    const dialog = useRef(null);
    const heading = useRef(null);
    const pending = useRef(null);
    const [snapshot, setSnapshot] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        if (document.hidden || pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setLoading(true);
        setError("");
        const started = performance.now();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const data = await safetyRequest("message-receipts", "GET", undefined, controller.signal);
            if (pending.current !== controller || controller.signal.aborted) return;
            // Anchor deadlines to server time. A slow response can only shorten the displayed window.
            const serverTime = Date.parse(data.asOf);
            const items = data.receipts.map(row => ({ ...row, deadline: started + Date.parse(row.expiresAt) - serverTime }))
                .filter(row => row.deadline > performance.now());
            setSnapshot({ asOf: data.asOf, items });
        } catch {
            if (pending.current === controller) setError("Couldn’t update your reports. Check your connection and try again.");
        } finally {
            clearTimeout(timeout);
            if (pending.current === controller) { pending.current = null; setLoading(false); }
        }
    }, []);

    useEffect(() => {
        const panel = dialog.current;
        panel.showModal();
        heading.current.focus();
        load();
        function cancel() {
            pending.current?.abort();
            pending.current = null;
        }
        function visibility() {
            if (document.hidden) {
                cancel();
                setSnapshot(null);
                setError("");
                setLoading(true);
            } else load();
        }
        document.addEventListener("visibilitychange", visibility);
        return () => {
            document.removeEventListener("visibilitychange", visibility);
            cancel();
            panel.close();
        };
    }, [load]);

    useEffect(() => {
        if (!snapshot?.items.length) return;
        const next = Math.min(...snapshot.items.map(row => row.deadline));
        const timer = setTimeout(() => {
            const now = performance.now();
            setSnapshot(current => current && { ...current, items: current.items.filter(row => row.deadline > now) });
        }, Math.max(1, Math.ceil(next - performance.now())));
        return () => clearTimeout(timer);
    }, [snapshot]);

    return <dialog ref={dialog} className="my-reports" aria-labelledby="my-reports-title"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <header className="my-reports-header">
            <h2 id="my-reports-title" tabIndex={-1} ref={heading}>My reports</h2>
            <button type="button" aria-label="Close my reports" onClick={onClose}><X size={19} aria-hidden="true" /></button>
        </header>
        <p className="my-reports-intro">Your message and comment reports from the past seven days.</p>
        <div className="my-reports-tools">
            <span role="status">{loading ? "Checking reports…" : snapshot && <>Updated <Time value={snapshot.asOf} /></>}</span>
            <button type="button" disabled={loading} onClick={load}><RefreshCw size={15} aria-hidden="true" />Refresh</button>
        </div>
        {error && <p className="my-reports-error" role="alert">{error}</p>}
        {snapshot?.items.length === 0 && <p className="my-reports-empty">No recent reports.</p>}
        {Boolean(snapshot?.items.length) && <ul aria-label="Your reports">
            {snapshot.items.map(row => <li key={row.receipt}>
                <div className="my-report-heading">
                    <h3>{row.source === "comment" ? "Post comment" : row.source === "group" ? "Group message" : "Direct message"}</h3>
                    <span className="my-report-status" data-status={row.status}>{statuses[row.status]}</span>
                </div>
                <p>{reasons[row.reason] || "Other"} · <Time value={row.submittedAt} /></p>
                {row.status === "reviewed" && row.outcome && <p className="my-report-result">
                    {outcomes[row.outcome]}{row.reviewedAt && <> · <Time value={row.reviewedAt} /></>}
                </p>}
                <p className="my-report-id">Reference <code>{row.receipt}</code></p>
            </li>)}
        </ul>}
    </dialog>;
}

import { contentReportReasons, reportSourceLabel } from "./reportSource";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Flag, RefreshCw } from "lucide-react";
import { safetyRequest } from "./safetyApi";
import "../../styles/my-reports.css";

const statuses = { received: "Received", in_review: "In review", reviewed: "Reviewed" };
const outcomes = { violation: "Policy violation found", no_violation: "No violation found", insufficient_context: "Insufficient context" };
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Time({ value }) {
    return <time dateTime={value}>{date.format(new Date(value))}</time>;
}

const appealStatuses = { received: "Appeal received", in_review: "Appeal in review", reviewed: "Appeal reviewed" };

function AppealForm({ row, onSubmitted }) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState("");
    const pending = useRef(null);
    const trigger = useRef(null);
    const input = useRef(null);
    useEffect(() => () => pending.current?.abort(), []);
    useEffect(() => { if (open) input.current?.focus(); }, [open]);

    async function submit(event) {
        event.preventDefault();
        if (pending.current || !note.trim()) return;
        const controller = new AbortController();
        pending.current = controller;
        setBusy(true); setError("");
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            await safetyRequest("message-receipts/" + row.receipt + "/appeal", "POST", { note: note.trim() }, controller.signal);
            setSent(true);
            trigger.current?.closest("li")?.querySelector("h3")?.focus();
            onSubmitted();
        } catch (err) {
            setError(controller.signal.aborted ? "Could not confirm your appeal. Refresh or retry." : err.message);
        } finally {
            clearTimeout(timer); pending.current = null; setBusy(false);
        }
    }
    if (sent) return <p role="status">Appeal received.</p>;
    return <div className="report-appeal">
        <button type="button" ref={trigger} aria-expanded={open} disabled={busy}
            onClick={() => { setOpen(!open); setError(""); }}>{open ? "Cancel appeal" : "Appeal decision"}</button>
        {open && <form onSubmit={submit}>
            <p>You can appeal once before <Time value={row.expiresAt} />. A different reviewer will see your note and the original report.</p>
            <label>Reason for appeal<textarea ref={input} rows={3} maxLength={500} required value={note}
                disabled={busy} onChange={e => setNote(e.target.value)} /></label>
            {error && <p role="alert" className="my-reports-error">{error}</p>}
            <button type="submit" disabled={busy || !note.trim()}>{busy ? "Submitting…" : "Submit appeal"}</button>
        </form>}
    </div>;
}

export default function MyReports({ onBack, onClose, inline = false }) {
    const back = useRef(null);
    const pending = useRef(null);
    const [snapshot, setSnapshot] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const leave = onBack || onClose;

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
        back.current?.focus({ preventScroll: true });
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

    const Root = inline ? "section" : "main";
    return <Root className="my-reports-view" aria-label="My reports">
        <header className="my-reports-bar">
            {!inline && <button type="button" ref={back} aria-label="Back from my reports" onClick={leave}><ArrowLeft size={20} /></button>}
            {!inline && <strong>My reports</strong>}
            <button type="button" className="my-reports-refresh" disabled={loading} onClick={load}>
                <RefreshCw size={15} aria-hidden="true" /> Refresh
            </button>
        </header>
        <div className="my-reports-content">
            <div className="my-reports-tools">
                <p className="my-reports-intro">Your reports from the past seven days.</p>
                <span role="status">{loading ? "Checking reports…" : snapshot && <>Updated <Time value={snapshot.asOf} /></>}</span>
            </div>
            {error && <p className="my-reports-error" role="alert">{error}</p>}
            {snapshot?.items.length === 0 && <div className="my-reports-empty">
                <Flag size={26} aria-hidden="true" />
                <strong>No recent reports.</strong>
                <span>Reports you submit appear here for seven days with their review status.</span>
            </div>}
            {Boolean(snapshot?.items.length) && <ul className="my-reports-list" aria-label="Your reports">
                {snapshot.items.map(row => <li key={row.receipt}>
                    <div className="my-report-heading">
                        <h3 tabIndex={-1}>{reportSourceLabel(row.source)}</h3>
                        <span className="my-report-status" data-status={row.appeal?.status || row.status}>{row.appeal ? appealStatuses[row.appeal.status] : statuses[row.status]}</span>
                    </div>
                    <p>{contentReportReasons[row.reason] || "Other"} · <Time value={row.submittedAt} /></p>
                    {row.appeal && <p>Original decision · {outcomes[row.appeal.originalOutcome]}</p>}
                    {row.status === "reviewed" && (!row.appeal || row.appeal.status === "reviewed") && row.outcome && <p className="my-report-result">
                        {row.appeal && "Appeal decision · "}{outcomes[row.outcome]}{row.reviewedAt && <> · <Time value={row.reviewedAt} /></>}
                    </p>}
                    <p className="my-report-id">Reference <code>{row.receipt}</code></p>
                    {row.status === "reviewed" && row.outcome && !row.appeal && <AppealForm row={row} onSubmitted={load} />}
                </li>)}
            </ul>}
        </div>
    </Root>;
}

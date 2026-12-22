import { contentReportReasons, reportSourceLabel } from "../components/safety/reportSource";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, LockKeyhole, ShieldCheck } from "lucide-react";
import { authFetch } from "../auth/webSession";
import "../styles/review.css";

const decisions = { violation: "Policy violation", no_violation: "No violation", insufficient_context: "Insufficient context" };
const violationReasons = { spam: "Spam", harassment: "Harassment", threat: contentReportReasons.threat, impersonation: "Impersonation", other_policy_violation: "Other policy violation" };
const decisionReasonLabels = { ...violationReasons, within_policy: "Within policy", excerpt_inconclusive: "Evidence inconclusive" };
const dateTime = value => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

async function request(path, { key, body, signal } = {}) {
    const headers = {};
    if (key) headers["X-ChatNOVA-Review"] = key;
    if (body) headers["Content-Type"] = "application/json";
    const response = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/review" + path, {
        method: path === "/access" ? "GET" : "POST", headers, cache: "no-store", signal,
        body: body && JSON.stringify(body)
    });
    if (response.status === 204) return;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.message || "Request failed. Try again."), {
        status: response.status, code: data.code
    });
    return data;
}

export default function Review({ embedded = false, inline = false, onBack } = {}) {
    const [phase, setPhase] = useState("checking");
    const [attempt, setAttempt] = useState(0);
    const [code, setCode] = useState("");
    const [item, setItem] = useState(null);
    const [evidence, setEvidence] = useState(null);
    const [outcome, setOutcome] = useState("");
    const [reasonCode, setReasonCode] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const grant = useRef(null);
    const pending = useRef(null);
    const grantTimer = useRef(null);
    const caseTimer = useRef(null);
    const heading = useRef(null);

    const clearCase = useCallback(() => {
        clearTimeout(caseTimer.current);
        setItem(null);
        setEvidence(null);
        setOutcome("");
        setReasonCode("");
    }, []);

    const lock = useCallback((nextPhase = "locked", notice = "") => {
        pending.current?.abort();
        pending.current = null;
        clearTimeout(grantTimer.current);
        const key = grant.current;
        grant.current = null;
        if (key) request("/lock", { key }).catch(() => { });
        clearCase();
        setBusy(false);
        setCode("");
        setError(notice);
        setPhase(nextPhase);
    }, [clearCase]);

    useEffect(() => {
        const controller = new AbortController();
        setPhase("checking");
        setError("");
        request("/access", { signal: controller.signal }).then(() => {
            if (!controller.signal.aborted) setPhase("locked");
        }).catch(err => {
            if (controller.signal.aborted) return;
            setPhase(err.status === 403 || err.status === 401 ? "denied" : "offline");
        });
        return () => controller.abort();
    }, [attempt]);

    useEffect(() => {
        function leave() { if (grant.current || pending.current) lock(); else setCode(""); }
        function onVisibility() { if (document.hidden) leave(); }
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", leave);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", leave);
            lock();
        };
    }, [lock]);

    useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [phase]);

    async function act(path, body, onSuccess) {
        if (pending.current || document.hidden) return;
        const controller = new AbortController();
        pending.current = controller;
        setError("");
        setBusy(true);
        const started = performance.now();
        try {
            const data = await request(path, { body, key: grant.current, signal: controller.signal });
            if (pending.current === controller) onSuccess(data, started);
        } catch (err) {
            if (pending.current !== controller) return;
            if ((err.status === 403 && err.code !== "invalid_code") || err.status === 401) {
                lock(err.code === "review_locked" ? "locked" : "denied");
            } else if (err.status === 404 || err.status === 409) {
                clearCase();
                setPhase("ready");
                setError(err.message);
            } else {
                if (err.code === "invalid_code") setCode("");
                setError(err.status ? err.message : "Connection interrupted. Try again.");
            }
        } finally {
            if (pending.current === controller) { pending.current = null; setBusy(false); }
        }
    }

    function unlock(event) {
        event.preventDefault();
        act("/unlock", { code }, (data, started) => {
            grant.current = data.key;
            setCode("");
            setPhase("ready");
            grantTimer.current = setTimeout(() => lock("locked", "Review access expired."),
                Math.max(0, Date.parse(data.until) - data.serverTime - (performance.now() - started)));
        });
    }
    function next() {
        act("/next", undefined, (data, started) => {
            clearCase();
            setItem(data.item);
            setPhase(data.item ? "claimed" : "empty");
            if (data.item) caseTimer.current = setTimeout(() => {
                pending.current?.abort();
                pending.current = null;
                setBusy(false);
                clearCase();
                setPhase("ready");
                setError("Assignment expired. Request a case to continue.");
            }, Math.max(0, Date.parse(data.item.until) - data.serverTime - (performance.now() - started)));
        });
    }
    function open() {
        act("/" + item.id + "/open", { lease: item.lease }, data => {
            setEvidence(data);
            setPhase("open");
        });
    }
    function decide(event) {
        event.preventDefault();
        act("/" + item.id + "/decision", { lease: item.lease, outcome, reasonCode }, () => {
            clearCase();
            setPhase("recorded");
        });
    }
    const titles = {
        checking: "Checking access…", offline: "Couldn’t check access", denied: "Staff access required",
        locked: "Verify your identity", ready: "Ready to review", empty: "Queue is clear",
        claimed: "Assigned report", open: "Review evidence", recorded: "Decision recorded"
    };
    const Root = inline ? "section" : "main";
    return <Root className={`review-page ${embedded ? "review-embedded" : ""}`} aria-label="Report review">
        {embedded && <header className="review-bar">
            {!inline && <button type="button" aria-label="Back from report review" onClick={onBack}><ArrowLeft size={20} /></button>}
            <strong>Report review</strong>
            {grant.current && <button type="button" className="review-lock-btn" onClick={() => lock()}><LockKeyhole size={16} /> Lock review</button>}
        </header>}
        <div className="review-shell">
            {!embedded && <header className="review-header">
                <Link to="/chat"><ArrowLeft size={18} /> Back to chat</Link>
                {grant.current && <button type="button" onClick={() => lock()}><LockKeyhole size={16} /> Lock review</button>}
            </header>}
            {!embedded && <div className="review-title"><ShieldCheck aria-hidden="true" /><h1>Report review</h1></div>}
            <section className="review-card" aria-labelledby="review-heading">
                <h2 id="review-heading" tabIndex={-1} ref={heading}>{titles[phase]}</h2>
                {error && <p className="review-error" role="alert">{error}</p>}
                {phase === "offline" && <button onClick={() => setAttempt(v => v + 1)}>Try again</button>}
                {phase === "denied" && <p>This account needs reviewer access to open the queue.</p>}
                {phase === "locked" && <form onSubmit={unlock}>
                    <label htmlFor="review-code">Authenticator code</label>
                    <input id="review-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                        maxLength={6} placeholder="6 digits" required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} />
                    <button className="review-primary" disabled={busy || code.length !== 6}>Unlock review</button>
                </form>}
                {phase === "empty" && <p>No eligible reports are waiting for you.</p>}
                {phase === "ready" && <p>Reports of physical threats and cases waiting at least 24 hours come first. The oldest report in each group is assigned first.</p>}
                {["ready", "empty", "recorded"].includes(phase) &&
                    <button className="review-primary" onClick={next} disabled={busy}>Get next case</button>}
                {item && <>
                    <dl className="review-meta">
                        {item.appeal && <div><dt>Review type</dt><dd>Appeal</dd></div>}
                        <div><dt>Source</dt><dd>{reportSourceLabel(item.source)}</dd></div>
                        <div><dt>Reported for</dt><dd>{contentReportReasons[item.reason] || "Other"}</dd></div>
                        <div><dt>Received</dt><dd>{dateTime(item.receivedAt)}</dd></div>
                        <div><dt>Assigned until</dt><dd>{dateTime(item.until)}</dd></div>
                    </dl>
                    {phase === "claimed" && <><p>Opening the evidence records your access.</p>
                        <button className="review-primary" disabled={busy} onClick={open}>Open evidence</button></>}
                </>}
                {evidence && <>
                    {evidence.appeal && <>
                        <h3>Reason for appeal</h3><p className="review-note" dir="auto">{evidence.appeal.note}</p>
                        <h3>Original decision</h3><p>{decisions[evidence.appeal.originalOutcome]}
                            {decisionReasonLabels[evidence.appeal.originalReason] && " · " + decisionReasonLabels[evidence.appeal.originalReason]}</p>
                    </>}
                    {evidence.voice && <audio controls preload="none" aria-label="Reported voice note" src={evidence.voice} style={{maxWidth: "100%"}}/>}
                    {evidence.photo && <figure className="review-photo">
                        <img src={evidence.photo} alt={evidence.alt || "Reported photo"} />
                        <figcaption dir="auto">{evidence.alt}</figcaption></figure>}
                    {evidence.excerpt && <><h3>{item?.source === "story" ? "Story caption" : item?.source === "post" ? "Post caption" : "Reported excerpt"}</h3>
                        <blockquote dir="auto">{evidence.excerpt}</blockquote></>}
                    <p className="review-time">{evidence.photo ? "Posted" : "Sent"} {dateTime(evidence.sentAt)}</p>
                    {evidence.details && <><h3>Reporter’s note</h3><p className="review-note" dir="auto">{evidence.details}</p></>}
                    <form onSubmit={decide}>
                        <label htmlFor="review-outcome">Review outcome</label>
                        <select id="review-outcome" required value={outcome} onChange={e => {
                            const value = e.target.value;
                            setOutcome(value);
                            setReasonCode(({ no_violation: "within_policy", insufficient_context: "excerpt_inconclusive" })[value] || "");
                        }}>
                            <option value="" disabled>Select an outcome</option>
                            {Object.entries(decisions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                        {outcome === "violation" && <><label htmlFor="decision-reason">Decision reason</label>
                            <select id="decision-reason" required value={reasonCode} onChange={e => setReasonCode(e.target.value)}>
                                <option value="" disabled>Select a reason</option>
                                {Object.entries(violationReasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                            </select></>}
                        <button className="review-primary" disabled={busy || !reasonCode}>{item?.appeal ? "Record appeal decision" : "Record decision"}</button>
                    </form>
                </>}
                {busy && <p className="review-time" role="status">Working…</p>}
            </section>
        </div>
    </Root>;
}

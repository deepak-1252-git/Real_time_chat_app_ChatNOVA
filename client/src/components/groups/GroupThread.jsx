import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Flag, Send } from "lucide-react";
import { groupRequest } from "./groupRequest";
import MessageReportDialog from "../safety/MessageReportDialog";
import { usePrivateRead } from "../social/usePrivateRead";

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function GroupThread({ thread, onBack }) {
    const [trail, setTrail] = useState([""]);
    const before = trail.at(-1);
    const url = "/" + thread.id + "/messages";
    const [result, refresh] = usePrivateRead(["group", thread.id, thread.membership, before], async signal => {
        const started = performance.now();
        const data = await groupRequest(url + (before ? "?before=" + encodeURIComponent(before) : ""), "GET", null, signal);
        if (data.membership !== thread.membership) throw Object.assign(new Error("Membership changed."), { status: 404 });
        return { ...data, messages: data.messages.map(row => ({
            ...row, until: started + Date.parse(row.expiresAt) - data.serverTime
        })) };
    });
    const readError = result?.message;
    const [, tick] = useState(0);
    const data = result?.value;
    const page = data && { ...data, messages: data.messages.filter(item => item.until > performance.now()) };
    const deadline = page?.messages[0]?.until;
    const [revoked, setRevoked] = useState(false);
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState("");
    const [reportId, setReportId] = useState(null);
    const trigger = useRef(null);
    const reportMessage = !revoked && page?.messages.find(m => m.id === reportId && !m.mine);
    const key = useRef(null);
    const upload = useRef(null);
    const list = useRef(null);
    const atEnd = useRef(true);
    const back = useRef(null);

    useEffect(() => {
        back.current?.focus();
        return () => upload.current?.abort();
    }, []);

    useEffect(() => {
        if (revoked || [401, 403, 404].includes(result?.status)) {
            upload.current?.abort();
            setRevoked(true);
            setDraft("");
            setSendError("");
        }
    }, [revoked, result?.status]);
    useEffect(() => {
        if (deadline == null) return;
        const timer = setTimeout(() => tick(n => n + 1), Math.max(1, deadline - performance.now() + 1));
        return () => clearTimeout(timer);
    }, [deadline]);
    useEffect(() => { atEnd.current = true; }, [before]);

    useLayoutEffect(() => {
        if (data && list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
    }, [data]);

    function closeReport() {
        setReportId(null);
        requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : back.current)?.focus({ preventScroll: true }));
    }

    useEffect(() => {
        if (reportId && !reportMessage) closeReport();
    }, [reportId, reportMessage]);

    async function send(event) {
        event.preventDefault();
        const text = draft.trim();
        if (!text || upload.current || revoked) return;
        const controller = new AbortController();
        upload.current = controller;
        key.current ??= Date.now() + "." + crypto.randomUUID();
        setSending(true); setSendError("");
        const timeout = setTimeout(() => controller.abort(), 20000);
        try {
            await groupRequest(url, "POST", { text, clientMessageId: key.current, membership: thread.membership }, controller.signal);
            if (controller.signal.aborted) return;
            setDraft(""); key.current = null; atEnd.current = true;
            if (before) setTrail([""]);
            else refresh();
        } catch (err) {
            if (err.status === 404) setRevoked(true);
            else setSendError(controller.signal.aborted ? "Confirmation timed out. Retry the same message." : err.message || "Could not confirm send. Retry.");
        } finally { clearTimeout(timeout); upload.current = null; setSending(false); }
    }

    return <section className="group-thread" aria-label="Group conversation">
        <button type="button" className="group-back" ref={back} onClick={onBack}><ArrowLeft size={16} /> Back to groups</button>
        {revoked ? <p role="status">You no longer have access to this conversation.</p> : <>
            <p className="group-thread-note">Joined members can see your name and messages. Messages expire after 24 hours.</p>
            {(page?.next || before) && <nav className="group-actions" aria-label="Message pages">
                {page?.next && <button type="button" onClick={() => setTrail(t => [...t, page.next])}>Older messages</button>}
                {before && <button type="button" onClick={() => setTrail(t => t.slice(0, -1))}>Newer messages</button>}
            </nav>}
            {readError && <p role="alert">{readError} <button type="button" onClick={() => refresh()}>Retry history</button></p>}
            {!page && !readError && <p role="status">Loading messages…</p>}
            {page && !page.messages.length && <p>{before ? "No older messages on this page." : "No messages to show yet."}</p>}
            {page && page.messages.length > 0 && <ol className="group-messages" aria-label="Group messages" tabIndex={0} ref={list}
                onScroll={e => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48; }}>
                {page.messages.map(m => <li key={m.id} className={m.mine ? "own-text" : ""}>
                    <header><strong>{m.mine ? "You" : m.author}</strong><time dateTime={m.createdAt}>{clock.format(new Date(m.createdAt))}</time></header>
                    <p>{m.text}</p>
                    {!m.mine && <button type="button" className="group-report" aria-haspopup="dialog"
                        onClick={e => { trigger.current = e.currentTarget; setReportId(m.id); }}>
                        <Flag size={15} aria-hidden="true" /> Report message
                    </button>}
                </li>)}
            </ol>}
            <form className="group-text-form" onSubmit={send}>
                <label htmlFor="group-text">Message</label>
                <textarea id="group-text" value={draft} rows={2} maxLength={4000} readOnly={sending} onChange={e => {
                    setDraft(e.target.value); key.current = null; setSendError("");
                }} />
                <button type="submit" className="group-primary" disabled={sending || !draft.trim() || !page}>
                    <Send aria-hidden="true" size={16} />{sending ? "Sending…" : sendError ? "Retry send" : "Send message"}
                </button>
            </form>
            {sendError && <p role="alert">{sendError}</p>}
        </>}
        {reportMessage && <MessageReportDialog key={reportMessage.id} message={reportMessage} onClose={closeReport}
            source="group" onReport={(feedback, signal) => groupRequest(url + "/" + reportMessage.id + "/reports",
                "POST", { ...feedback, membership: thread.membership }, signal)} />}
    </section>;
}

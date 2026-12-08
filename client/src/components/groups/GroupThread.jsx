import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Flag, Send } from "lucide-react";
import { groupRequest } from "./groupRequest";
import MessageReportDialog from "../safety/MessageReportDialog";
import socket from "../../socket";

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function GroupThread({ thread, onBack }) {
    const [trail, setTrail] = useState([""]);
    const before = trail.at(-1);
    const [page, setPage] = useState(null);
    const [readError, setReadError] = useState("");
    const [revoked, setRevoked] = useState(false);
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState("");
    const [reportId, setReportId] = useState(null);
    const trigger = useRef(null);
    const reportMessage = !revoked && page?.messages.find(m => m.id === reportId && !m.mine);
    const key = useRef(null);
    const refresh = useRef(null);
    const upload = useRef(null);
    const list = useRef(null);
    const atEnd = useRef(true);
    const back = useRef(null);
    const url = "/" + thread.id + "/messages";

    useEffect(() => {
        back.current?.focus();
        return () => upload.current?.abort();
    }, []);

    useEffect(() => {
        if (revoked) {
            upload.current?.abort();
            setDraft(""); setSendError(""); setPage(null);
            return;
        }
        let closed = false, reading = null, queued = false, expiry, notification;
        setPage(null); setReadError(""); atEnd.current = true;
        async function load() {
            if (closed) return;
            if (reading) { queued = true; return; }
            const controller = new AbortController();
            reading = controller;
            try {
                const data = await groupRequest(url + (before ? "?before=" + encodeURIComponent(before) : ""), "GET", null, controller.signal);
                if (controller.signal.aborted || closed) return;
                if (data.membership !== thread.membership) { setRevoked(true); return; }
                setPage(data); setReadError("");
                clearTimeout(expiry);
                if (data.messages.length) {
                    const delay = Date.parse(data.messages[0].expiresAt) - data.serverTime;
                    expiry = setTimeout(() => invalidate(), Math.max(1, delay + 1));
                }
            } catch (err) {
                if (closed || controller.signal.aborted) return;
                setPage(null);
                if (err.status === 404) setRevoked(true);
                else setReadError(err.message || "Could not load group messages.");
            } finally {
                if (reading === controller) {
                    reading = null;
                    if (queued && !closed) { queued = false; void load(); }
                }
            }
        }
        function invalidate() {
            setPage(null);
            reading?.abort(); reading = null; queued = false;
            void load();
        }
        function signal(groupId) {
            if (groupId !== thread.id || document.hidden || notification) return;
            notification = setTimeout(() => { notification = null; void load(); }, 80);
        }
        const visible = () => { if (!document.hidden) invalidate(); };
        const accessEvents = ["connect", "groupsChanged", "connectionRemoved", "directoryChanged", "safetyChanged"];
        for (const event of accessEvents) socket.on(event, invalidate);
        socket.on("groupHistoryChanged", signal);
        document.addEventListener("visibilitychange", visible);
        const poll = setInterval(() => { if (!document.hidden) void load(); }, 20000);
        refresh.current = load;
        void load();
        return () => {
            closed = true; reading?.abort();
            clearTimeout(expiry); clearTimeout(notification); clearInterval(poll);
            refresh.current = null;
            for (const event of accessEvents) socket.off(event, invalidate);
            socket.off("groupHistoryChanged", signal);
            document.removeEventListener("visibilitychange", visible);
        };
    }, [before, url, thread.id, thread.membership, revoked]);

    useLayoutEffect(() => {
        if (page && list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
    }, [page]);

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
            else refresh.current?.();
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
            {readError && <p role="alert">{readError} <button type="button" onClick={() => refresh.current?.()}>Retry history</button></p>}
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

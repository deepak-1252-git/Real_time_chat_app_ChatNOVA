import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, Clock3, Flag, Send, Settings2, UsersRound } from "lucide-react";
import { syncGroupInbox, syncGroupMessages } from "../../cache/groups";
import { groupRequest } from "./groupRequest";
import MessageReportDialog from "../safety/MessageReportDialog";
import { usePrivateRead } from "../social/usePrivateRead";

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function useGroupRead(thread, messageId, connected) {
    const [visible, setVisible] = useState(!document.hidden);
    const [retry, setRetry] = useState(0);
    const [failed, setFailed] = useState(null);
    const acknowledged = useRef(null);
    const { id, membership } = thread;
    useEffect(() => {
        const update = () => setVisible(!document.hidden);
        document.addEventListener("visibilitychange", update);
        return () => document.removeEventListener("visibilitychange", update);
    }, []);
    useEffect(() => {
        if (!messageId || !visible || document.hidden || acknowledged.current === messageId) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            if (document.hidden) return;
            try {
                await groupRequest("/" + id + "/messages/read", "PUT", { membership, messageId },
                    AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
                if (!controller.signal.aborted) {
                    acknowledged.current = messageId;
                    setFailed(null);
                    if (!connected) syncGroupInbox();
                }
            } catch (error) {
                if (controller.signal.aborted) return;
                if ([404, 409].includes(error.status)) syncGroupMessages(id);
                setFailed(messageId);
            }
        }, 200);
        return () => { controller.abort(); clearTimeout(timer); };
    }, [id, membership, messageId, visible, retry, connected]);
    return failed && failed === messageId ? () => { setFailed(null); setRetry(n => n + 1); } : null;
}

export default function GroupThread({ thread, onBack, onManage, covered, connected, draft, onDraft }) {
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
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState("");
    const [reportId, setReportId] = useState(null);
    const trigger = useRef(null);
    const reportMessage = !revoked && page?.messages.find(m => m.id === reportId && !m.mine);
    const key = useRef(null);
    const upload = useRef(null);
    const list = useRef(null);
    const [atEnd, setAtEnd] = useState(true);
    const latest = !revoked && !covered && !reportId && !before && atEnd && page?.messages.at(-1);
    const retryRead = useGroupRead(thread, latest?.id, connected);
    const back = useRef(null);

    useEffect(() => {
        if (!document.querySelector("dialog[open]")) back.current?.focus({ preventScroll: true });
        return () => upload.current?.abort();
    }, []);

    useEffect(() => {
        if (!revoked && [401, 403, 404].includes(result?.status)) {
            upload.current?.abort();
            setRevoked(true);
            setSendError("");
        }
    }, [revoked, result?.status]);
    useEffect(() => {
        if (deadline == null) return;
        const timer = setTimeout(() => tick(n => n + 1), Math.max(1, deadline - performance.now() + 1));
        return () => clearTimeout(timer);
    }, [deadline]);
    function changePage(trail) {
        setAtEnd(true);
        setTrail(trail);
    }

    useLayoutEffect(() => {
        if (data && list.current && atEnd) list.current.scrollTop = list.current.scrollHeight;
    }, [data, atEnd]);

    const showingMessages = !revoked && Boolean(page?.messages.length);
    useLayoutEffect(() => {
        const el = list.current;
        if (!showingMessages || !atEnd || !el) return;
        const observer = new ResizeObserver(() => { el.scrollTop = el.scrollHeight; });
        observer.observe(el);
        return () => observer.disconnect();
    }, [showingMessages, atEnd]);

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
        if (!text || !page || upload.current || revoked) return;
        const controller = new AbortController();
        upload.current = controller;
        key.current ??= Date.now() + "." + crypto.randomUUID();
        setSending(true); setSendError("");
        const timeout = setTimeout(() => controller.abort(), 20000);
        try {
            await groupRequest(url, "POST", { text, clientMessageId: key.current, membership: thread.membership }, controller.signal);
            if (controller.signal.aborted) return;
            onDraft(""); key.current = null;
            changePage([""]);
            // A replayed send may succeed without another socket notification.
            if (!connected || sendError) { syncGroupInbox(); syncGroupMessages(thread.id); }
        } catch (err) {
            if (err.status === 404) setRevoked(true);
            else setSendError(controller.signal.aborted ? "Confirmation timed out. Retry the same message." : err.message || "Could not confirm send. Retry.");
        } finally { clearTimeout(timeout); upload.current = null; setSending(false); }
    }

    return <main className="group-thread" aria-label="Group conversation">
        <header className="group-bar">
            <button type="button" ref={back} aria-label="Back to inbox" onClick={onBack}><ArrowLeft size={20}/></button>
            <span className="group-avatar"><UsersRound size={22} aria-hidden="true"/></span>
            <div><h2 dir="auto">{thread.name}</h2><span>{connected ? "Private group" : "Reconnecting…"}</span></div>
            {!revoked && <button type="button" aria-haspopup="dialog" aria-label="Manage group"
                onClick={e => onManage(thread.id, e.currentTarget)}><Settings2 size={19}/><span>Manage</span></button>}
        </header>
        {revoked ? <p role="status">You no longer have access to this conversation.</p> : <>
            <div className="group-info">
                <p><Clock3 size={14} aria-hidden="true"/> Messages expire after 24 hours</p>
                {(page?.next || before) && <nav aria-label="Message pages">
                    {page?.next && <button type="button" onClick={() => changePage([...trail, page.next])}>Older messages</button>}
                    {before && <button type="button" onClick={() => changePage(trail.slice(0, -1))}>Newer messages</button>}
                </nav>}
            </div>
            {readError && <p role="alert">{readError} <button type="button" onClick={() => refresh()}>Retry history</button></p>}
            {!page && !readError && <p role="status">Loading messages…</p>}
            {page && !page.messages.length && <div className="group-empty">
                <span className="group-avatar"><UsersRound size={28}/></span>
                <h3>{before ? "No older messages on this page" : "Start the conversation"}</h3>
                <p>Joined members can see your name and messages.</p>
            </div>}
            {page && page.messages.length > 0 && <ol className="group-messages" aria-label="Group messages" tabIndex={0} ref={list}
                onScroll={e => { const el = e.currentTarget; setAtEnd(el.scrollHeight - el.clientHeight - el.scrollTop < 12); }}>
                {page.messages.map(m => <li key={m.id} className={m.mine ? "own-text" : ""}>
                    <header><strong>{m.mine ? "You" : m.author}</strong>
                        <time dateTime={m.createdAt}>{clock.format(new Date(m.createdAt))}</time></header>
                    <p dir="auto">{m.text}</p>
                    {!m.mine && <button type="button" className="group-report" aria-haspopup="dialog"
                        aria-label={"Report message from " + m.author} title="Report message"
                        onClick={e => { trigger.current = e.currentTarget; setReportId(m.id); }}>
                        <Flag size={15} aria-hidden="true"/>
                    </button>}
                </li>)}
            </ol>}
            {(before || !atEnd) && <button type="button" className="group-latest" onClick={() => changePage([""])}>
                <ArrowDown size={15}/> Jump to latest</button>}
            {retryRead && <p role="alert">Couldn’t update read status. <button onClick={retryRead}>Retry</button></p>}
            {sendError && <p role="alert">{sendError}</p>}
            <form className="group-text-form" onSubmit={send}>
                <textarea id="group-text" aria-label="Message" placeholder="Message the group" value={draft}
                    dir="auto" rows={1} maxLength={4000} readOnly={sending}
                    onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                            e.preventDefault();
                            e.currentTarget.form.requestSubmit();
                        }
                    }}
                    onChange={e => { onDraft(e.target.value); key.current = null; setSendError(""); }} />
                <button type="submit" aria-label={sending ? "Sending…" : sendError ? "Retry send" : "Send message"}
                    disabled={sending || !draft.trim() || !page}><Send aria-hidden="true" size={20}/></button>
            </form>
        </>}
        {reportMessage && <MessageReportDialog key={reportMessage.id} message={reportMessage} onClose={closeReport}
            source="group" onReport={(feedback, signal) => groupRequest(url + "/" + reportMessage.id + "/reports",
                "POST", { ...feedback, membership: thread.membership }, signal)} />}
    </main>;
}

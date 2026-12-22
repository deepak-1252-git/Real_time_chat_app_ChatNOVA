import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, Clock3, Info, Send, UsersRound } from "lucide-react";
import { syncGroupInbox, syncGroupMessages } from "../../cache/groups";
import { groupRequest } from "./groupRequest";
import MessageBubble from "../chat/MessageBubble";
import { PhotoComposer } from "../chat/ChatPhoto";
import { VoiceComposer } from "../chat/VoiceComposer";
import { useMessageActions } from "../chat/useMessageActions";
import { withUploads } from "../chat/messageActions";
import { useGroupMembers, useGroupTyping } from "./useGroupMembers";
import { usePrivateRead } from "../social/usePrivateRead";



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

export default function GroupThread({ thread, onBack, onManage, covered, connected, draft, onDraft, uploads }) {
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
    const { members } = useGroupMembers(thread.id, thread.membership);
    const typing = useGroupTyping(thread, members);
    const rows = revoked ? [] : page?.messages || [];
    const actions = useMessageActions({ rows, thread });
    const jobs = uploads.items.filter(job => job.thread?.id === thread.id && job.thread.membership === thread.membership);
    const visibleRows = before ? rows : withUploads(rows, jobs);
    function queue(kind, blob) {
        uploads.enqueue({ kind, blob, thread });
        changePage([""]);
    }
    const key = useRef(null);
    const upload = useRef(null);
    const list = useRef(null);
    const [atEnd, setAtEnd] = useState(true);
    const latest = !revoked && !covered && !actions.open && !before && atEnd && page?.messages.at(-1);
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
    }, [data, atEnd, visibleRows.length]);

    const showingMessages = !revoked && Boolean(visibleRows.length);
    useLayoutEffect(() => {
        const el = list.current;
        if (!showingMessages || !atEnd || !el) return;
        const observer = new ResizeObserver(() => { el.scrollTop = el.scrollHeight; });
        observer.observe(el);
        return () => observer.disconnect();
    }, [showingMessages, atEnd]);

    async function send(event) {
        event.preventDefault();
        typing.update(false);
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
        {actions.header || <header className="group-bar">
            <button type="button" ref={back} aria-label="Back to inbox" onClick={onBack}><ArrowLeft size={20}/></button>
            <button type="button" className="open-group-details" aria-haspopup="dialog" disabled={revoked}
                aria-label={"Group details for " + thread.name} onClick={e => onManage(thread.id, e.currentTarget)}>
                <span className="group-avatar"><UsersRound size={21} aria-hidden="true"/></span>
                <span className="group-caption"><strong dir="auto">{thread.name}</strong>
                    <small>{!connected ? "Reconnecting…" : typing.label || (members ?
                        members.length + (members.length === 1 ? " member" : " members") + " · " +
                        members.filter(m => m.online).length + " online" : "Private group")}</small></span>
                <Info size={19} aria-hidden="true"/>
            </button>
        </header>}
        {actions.overlays}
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
            {page && !visibleRows.length && <div className="group-empty">
                <span className="group-avatar"><UsersRound size={28}/></span>
                <h3>{before ? "No older messages on this page" : "Start the conversation"}</h3>
                <p>Joined members can see your name and messages.</p>
            </div>}
            {visibleRows.length > 0 && <div className="group-messages" role="region" aria-label="Group messages" tabIndex={0} ref={list}
                onScroll={e => { const el = e.currentTarget; setAtEnd(el.scrollHeight - el.clientHeight - el.scrollTop < 12); }}>
                {visibleRows.map(m => <MessageBubble key={m.id} actions={actions} thread={thread} message={m} isMine={m.mine}/>)}
            </div>}
            {(before || !atEnd) && <button type="button" className="group-latest" onClick={() => changePage([""])}>
                <ArrowDown size={15}/> Jump to latest</button>}
            {retryRead && <p role="alert">Couldn’t update read status. <button onClick={retryRead}>Retry</button></p>}
            {sendError && <p role="alert">{sendError}</p>}
            <form className="group-text-form" onSubmit={send}>
                <PhotoComposer connected={connected && !!page} onQueue={queue}/>
                <VoiceComposer connected={connected && !!page} onQueue={queue}/>
                <textarea id="group-text" onBlur={() => typing.update(false)} aria-label="Message" placeholder="Message the group" value={draft}
                    dir="auto" rows={1} maxLength={4000} readOnly={sending}
                    onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                            e.preventDefault();
                            e.currentTarget.form.requestSubmit();
                        }
                    }}
                    onChange={e => { typing.update(Boolean(e.target.value.trim())); onDraft(e.target.value); key.current = null; setSendError(""); }} />
                <button type="submit" aria-label={sending ? "Sending…" : sendError ? "Retry send" : "Send message"}
                    disabled={sending || !draft.trim() || !page}><Send aria-hidden="true" size={20}/></button>
            </form>
        </>}
    </main>;
}

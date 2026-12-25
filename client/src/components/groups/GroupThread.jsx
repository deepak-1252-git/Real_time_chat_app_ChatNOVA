import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, Clock3, Info, Send, UsersRound } from "lucide-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { groupRows } from "../../cache/groupHistory";
import { denied } from "../../cache/client";
import { syncGroupInbox, syncGroupMessages } from "../../cache/groups";
import { groupRequest, historyOptions } from "./groupRequest";
import MessageBubble from "../chat/MessageBubble";
import { PhotoComposer } from "../chat/ChatPhoto";
import { VoiceComposer } from "../chat/VoiceComposer";
import { useMessageActions } from "../chat/useMessageActions";
import { pendingJobs, withUploads } from "../chat/messageActions";
import { useGroupMembers, useGroupTyping } from "./useGroupMembers";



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

export default function GroupThread({ thread, onBack, onManage, covered, connected, draft, onDraft, uploads, outbox }) {
    const { data, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery(historyOptions(thread));
    const revoked = denied(error);
    const [, tick] = useState(0);
    const rows = revoked ? [] : groupRows(data, performance.now());
    const deadline = rows[0]?.until;
    const [sendError, setSendError] = useState("");
    const { members } = useGroupMembers(thread.id, thread.membership);
    const typing = useGroupTyping(thread, members);
    const actions = useMessageActions({ rows, thread });
    const jobs = uploads.items.filter(job => job.thread?.id === thread.id && job.thread.membership === thread.membership);
    const visibleRows = withUploads(actions.rows, [...jobs, ...pendingJobs(outbox, null, thread)]);
    function queue(kind, blob) {
        uploads.enqueue({ kind, blob, thread });
        latestPage();
    }
    const list = useRef(null);
    const [atEnd, setAtEnd] = useState(true);
    const latest = !revoked && !covered && !actions.open && atEnd && rows.at(-1);
    const retryRead = useGroupRead(thread, latest?.id, connected);
    const back = useRef(null);

    useEffect(() => {
        if (!document.querySelector("dialog[open]")) back.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        if (deadline == null) return;
        const timer = setTimeout(() => tick(n => n + 1), Math.max(1, deadline - performance.now() + 1));
        return () => clearTimeout(timer);
    }, [deadline]);
    function latestPage() {
        setAtEnd(true);
        if (list.current) list.current.scrollTop = list.current.scrollHeight;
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

    function send(event) {
        event.preventDefault();
        typing.update(false);
        const text = draft.trim();
        if (!text || !data || revoked) return;
        const problem = outbox.enqueue("group:" + thread.id, text, thread);
        setSendError(problem);
        if (!problem) {
            onDraft("");
            latestPage();
        }
    }

    return <main className="group-thread" aria-label="Group conversation">
        {actions.header || <header className="group-bar">
            <button type="button" ref={back} aria-label="Back to inbox" onClick={onBack}><ArrowLeft size={20}/></button>
            <button type="button" className="open-group-details" aria-haspopup="dialog" disabled={revoked}
                aria-label={"Group details for " + thread.name} onClick={e => onManage(thread.id, e.currentTarget)}>
                <span className="group-avatar"><UsersRound size={21} aria-hidden="true"/></span>
                <span className="group-caption"><strong dir="auto">{thread.name}</strong>
                    <small>{typing.label || (members ?
                        members.length + (members.length === 1 ? " member" : " members") + " · " +
                        members.filter(m => m.online).length + " online" : "Private group")}</small></span>
                <Info size={19} aria-hidden="true"/>
            </button>
        </header>}
        {actions.overlays}
        {revoked ? <p role="status">You no longer have access to this conversation.</p> : <>
            <div className="group-info">
                <p><Clock3 size={14} aria-hidden="true"/> Messages expire after 24 hours</p>
                {hasNextPage && <button type="button" disabled={isFetchingNextPage} onClick={() => {
                    setAtEnd(false);
                    void fetchNextPage({ cancelRefetch: false });
                }}>{isFetchingNextPage ? "Loading older messages…" : "Older messages"}</button>}
            </div>
            {error && <p role="alert">Could not refresh messages. <button type="button" onClick={() => refetch()}>Retry history</button></p>}
            {!data && !error && <p role="status">Loading messages…</p>}
            {data && !visibleRows.length && <div className="group-empty">
                <span className="group-avatar"><UsersRound size={28}/></span>
                <h3>Start the conversation</h3>
                <p>Joined members can see your name and messages.</p>
            </div>}
            {visibleRows.length > 0 && <div className="group-messages" role="region" aria-label="Group messages" tabIndex={0} ref={list}
                onScroll={e => { const el = e.currentTarget; setAtEnd(el.scrollHeight - el.clientHeight - el.scrollTop < 12); }}>
                {visibleRows.map(m => <MessageBubble key={m.id} actions={actions} thread={thread} message={m} isMine={m.mine}/>)}
            </div>}
            {!atEnd && <button type="button" className="group-latest" onClick={latestPage}>
                <ArrowDown size={15}/> Jump to latest</button>}
            {retryRead && <p role="alert">Couldn’t update read status. <button onClick={retryRead}>Retry</button></p>}
            {sendError && <p role="alert">{sendError}</p>}
            <form className="group-text-form" onSubmit={send}>
                <PhotoComposer connected={!!data} onQueue={queue}/>
                <VoiceComposer connected={!!data} onQueue={queue}/>
                <textarea id="group-text" onBlur={() => typing.update(false)} aria-label="Message" placeholder="Message the group" value={draft}
                    dir="auto" rows={1} maxLength={4000}
                    onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                            e.preventDefault();
                            e.currentTarget.form.requestSubmit();
                        }
                    }}
                    onChange={e => { typing.update(Boolean(e.target.value.trim())); onDraft(e.target.value); setSendError(""); }} />
                <button type="submit" aria-label="Send message"
                    disabled={!draft.trim() || !data}><Send aria-hidden="true" size={20}/></button>
            </form>
        </>}
    </main>;
}

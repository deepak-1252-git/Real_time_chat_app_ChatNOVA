import { useCallback, useState, useEffect, useRef } from "react";
import { SaveAttachment } from "./ChatPhoto";
import { stickerIds } from "./interactions";
import { MessageTools, ReactionPill } from "./MessageTools";
import { CheckSquare, Reply, Copy, Flag, Trash2, X } from "lucide-react";
import { useMobileBack } from "../../hooks/useMobileBack";
import { authFetch } from "../../auth/webSession";
import { cache, generation, threadKey, phoneCache } from "../../cache/client";
import { eraseMessages, reactToMessage } from "../../cache/chat";
import { syncGroupInbox, syncGroupMessages } from "../../cache/groups";
import MessageReportDialog from "../safety/MessageReportDialog";
import { groupRequest } from "../groups/groupRequest";
import Modal from "../media/Modal";
import { copyText, owns, removable, summary, projectedMessages } from "./messageActions";
import "../../styles/conversation.css";

const idOf = row => row._id || row.id;
export function useMessageActions({ rows: source, viewer, peer, thread, onReact, pagination }) {
    const [edits, setEdits] = useState(new Map());
    const [hidden, setHidden] = useState(new Set());
    const inFlight = useRef(new Set());
    const rows = projectedMessages(source, viewer, edits, hidden);
    const [replyId, setReply] = useState(null);
    const [jump, setJump] = useState(null);
    const byId = new Map(rows.map(row => [idOf(row), row]));
    const reply = byId.get(replyId);
    const chooseReply = row => {
        setReply(idOf(row));
        requestAnimationFrame(() => document.querySelector(".message-input-area [aria-label='Message']")?.focus());
    };
    const [selection, setSelection] = useState([]);
    const [popup, setPopup] = useState(null);
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const target = useRef(null);
    useEffect(() => {
        if (!jump || jump.loading) return;
        const node = document.querySelector('[data-message-id="' + jump.id + '"]');
        if (node) {
            node.scrollIntoView({ block: "center", behavior: "instant" });
            node.querySelector(".message-bubble")?.focus({ preventScroll: true });
            node.classList.add("quote-highlight");
            setTimeout(() => node.classList.remove("quote-highlight"), 1600);
            setJump(null);
        } else if (pagination?.state !== "loading") {
            if (!pagination?.cursor || pagination.state === "error" || jump.left === 0 ||
                jump.last === pagination.cursor) {
                setNotice("Original unavailable or outside the loaded history.");
                setJump(null);
            } else {
                const waiting = { ...jump, loading: true };
                setJump(waiting);
                void Promise.resolve(pagination.loadOlder()).finally(() => {
                    setJump(current => current !== waiting ? current :
                        { ...jump, left: jump.left - 1, last: pagination.cursor });
                });
            }
        }
    }, [jump, pagination, rows]);
    const selected = rows.filter(m => selection.includes(idOf(m)));
    const active = rows.find(m => idOf(m) === popup?.id);
    const choosing = selected.length > 0;
    const url = thread && "/" + thread.id + "/messages";
    const membership = thread?.membership;
    const clear = () => setSelection([]);
    useMobileBack(choosing, clear);
    useEffect(() => {
        if (selection.length !== selected.length) setSelection(selected.map(idOf));
        if (popup?.id && !active) setPopup(null);
    }, [selection, selected, popup, active]);
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(""), 3200);
        return () => clearTimeout(timer);
    }, [notice]);
    function toggle(id) {
        if (selection.includes(id)) setSelection(selection.filter(value => value !== id));
        else if (selection.length < 100) setSelection([...selection, id]);
        else setNotice("Select up to 100 messages.");
    }
    const close = useCallback(() => {
        setPopup(null);
        requestAnimationFrame(() => target.current?.focus({ preventScroll: true }));
    }, []);
    function show(row, button) {
        target.current = button;
        if (choosing) toggle(idOf(row));
        else setPopup({ mode: "options", id: idOf(row), anchor: button });
    }
    async function react(row, emoji) {
        if (popup) close();
        const id = idOf(row);
        if (inFlight.current.has(id)) return;
        const session = generation();
        const next = summary(row, viewer).some(r => r.mine && r.emoji === emoji) ? null : emoji;
        inFlight.current.add(id);
        setEdits(old => new Map(old).set(id, next));
        try {
            if (thread) {
                await groupRequest(url + "/" + id + "/reaction", "PUT",
                    { membership, emoji: next }, AbortSignal.timeout(12000));
                if (session !== generation()) return;
                cache.setQueryData(["group", thread.id, membership], data => data && ({
                    ...data, pages: data.pages.map(page => ({
                        ...page, messages: projectedMessages(page.messages, viewer, new Map([[id, next]]), new Set())
                    }))
                }));
                syncGroupMessages(thread.id);
            } else {
                const reply = await onReact(id, emoji);
                if (!reply?.success) throw new Error();
                if (session === generation()) reactToMessage(reply);
            }
        } catch {
            setNotice("Couldn’t update the reaction. Try again.");
            if (generation() === session) {
                if (thread) syncGroupMessages(thread.id);
                else cache.invalidateQueries({ queryKey: threadKey(peer) });
            }
        } finally {
            inFlight.current.delete(id);
            setEdits(old => { const copy = new Map(old); copy.delete(id); return copy; });
        }
    }
    async function copy(items = selected) {
        try {
            await navigator.clipboard.writeText(copyText(items));
            clear();
            setNotice("Copied to clipboard.");
        } catch { setNotice("Clipboard unavailable. Allow clipboard access and try again."); }
    }
    const deleting = active ? [active] : selected;
    async function remove() {
        if (busy || !removable(deleting, viewer)) return;
        setBusy(true);
        const session = generation();
        const ids = deleting.map(idOf);
        phoneCache?.forgetHistory(thread ? "group" : "thread", thread?.id || peer);
        setHidden(old => new Set([...old, ...ids]));
        close();
        clear();
        try {
            const signal = AbortSignal.timeout(20000);
            if (thread) {
                await groupRequest(url + "/delete", "POST", { ids, membership }, signal);
                if (session !== generation()) return;
                const queryKey = ["group", thread.id, membership];
                await cache.cancelQueries({ queryKey });
                cache.setQueryData(queryKey, data => data && ({
                    ...data, pages: data.pages.map(page => ({
                        ...page, messages: page.messages.filter(m => !ids.includes(m.id))
                    }))
                }));
                for (const id of ids) cache.removeQueries({ queryKey: ["media", "group", thread.id, membership, id] });
                syncGroupMessages(thread.id);
                syncGroupInbox();
            } else {
                const res = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/messages/" + peer + "/actions/delete",
                    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }), signal });
                if (!res.ok) throw new Error();
                if (session === generation()) eraseMessages({ peer, ids });
            }
        } catch { setNotice("Couldn’t confirm deletion. Check the chat and try again."); }
        finally {
            setHidden(old => { const copy = new Set(old); ids.forEach(id => copy.delete(id)); return copy; });
            setBusy(false);
        }
    }

    const header = choosing && <header className="selection-bar" onKeyDown={e => { if (e.key === "Escape") clear(); }}>
        <button type="button" aria-label="Close selection" onClick={clear}><X/></button>
        <strong aria-live="polite">{selected.length} selected</strong>
        <button type="button" aria-label="Copy selected messages" title="Copy" onClick={() => copy()}><Copy/></button>
        {removable(selected, viewer) && <button type="button" aria-label="Delete for everyone" title="Delete for everyone"
            onClick={() => setPopup({ mode: "delete" })}><Trash2/></button>}
    </header>;
    const overlays = <>
        {notice && <div className="action-notice" role="status">{notice}</div>}
        {popup?.mode === "options" && active && <MessageTools anchor={popup.anchor} dismiss={close}>
            <ReactionPill current={summary(active, viewer).find(r => r.mine)?.emoji} onPick={emoji => react(active, emoji)}/>
            <div className="nova-tool-row">
                <button type="button" onClick={() => { close(); chooseReply(active); }}><Reply/>Reply</button>
                <button type="button" onClick={() => { close(); void copy([active]); }}><Copy/>Copy</button>
                {(active.photo || active.voiceMs > 0 || stickerIds.includes(active.stickerId)) &&
                    <SaveAttachment key={idOf(active)} message={active} peer={peer} thread={thread}
                        onDone={feedback => { close(); if (feedback) setNotice(feedback); }}/>}
                <button type="button" onClick={() => { toggle(idOf(active)); close(); }}><CheckSquare/>Select</button>
                {owns(active, viewer) ?
                    <button type="button" className="danger" aria-label="Delete for everyone" onClick={() => setPopup({ ...popup, mode: "delete" })}><Trash2/>Delete</button> :
                    <button type="button" aria-label="Report message" onClick={() => setPopup({ ...popup, mode: "report" })}><Flag/>Report</button>}
            </div>
        </MessageTools>}
        {popup?.mode === "delete" && removable(deleting, viewer) &&
            <Modal label="Confirm deletion" className="bubble-actions delete-dialog" onDismiss={() => !busy && close()}>
                <h2>Delete {deleting.length === 1 ? "this message" : deleting.length + " messages"} for everyone?</h2>
                <p>This can’t be undone.</p>
                <button type="button" className="danger" disabled={busy} onClick={remove}><Trash2/>{busy ? "Deleting…" : "Delete for everyone"}</button>
                <button type="button" disabled={busy} onClick={close}>Cancel</button>
            </Modal>}
        {popup?.mode === "report" && active && <MessageReportDialog message={active} onClose={close}
            source={thread ? "group" : "direct"} onReport={thread ? (feedback, signal) =>
                groupRequest(url + "/" + active.id + "/reports", "POST", { ...feedback, membership }, signal) : undefined}/>}
    </>;
    return { rows, reply, chooseReply, cancelReply: () => setReply(null), byId,
        jump: id => { if (/^[a-f0-9]{24}$/.test(id)) setJump({ id, left: 20 }); },
        header, overlays, open: Boolean(popup), choosing, selection, show, toggle, react };
}

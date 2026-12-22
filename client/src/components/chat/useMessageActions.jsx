import { useState, useEffect, useRef } from "react";
import { CheckSquare, Copy, Flag, Trash2, X } from "lucide-react";
import { useMobileBack } from "../../hooks/useMobileBack";
import { authFetch } from "../../auth/webSession";
import { generation } from "../../cache/client";
import { eraseMessages } from "../../cache/chat";
import { syncGroupInbox, syncGroupMessages } from "../../cache/groups";
import MessageReportDialog from "../safety/MessageReportDialog";
import { groupRequest } from "../groups/groupRequest";
import Modal from "../media/Modal";
import { copyText, owns, reactions, removable, summary } from "./messageActions";
import "../../styles/conversation.css";

const idOf = row => row._id || row.id;
export function useMessageActions({ rows, viewer, peer, thread, onReact }) {
    const [selection, setSelection] = useState([]);
    const [popup, setPopup] = useState(null);
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const target = useRef(null);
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
    function close() {
        setPopup(null);
        requestAnimationFrame(() => target.current?.focus({ preventScroll: true }));
    }
    function show(row, button) {
        target.current = button;
        if (choosing) toggle(idOf(row));
        else setPopup({ mode: "options", id: idOf(row) });
    }
    async function react(row, emoji) {
        if (popup) close();
        try {
            if (thread) {
                const mine = summary(row, viewer).some(item => item.mine && item.emoji === emoji);
                await groupRequest(url + "/" + row.id + "/reaction", "PUT",
                    { membership, emoji: mine ? null : emoji }, AbortSignal.timeout(12000));
                syncGroupMessages(thread.id);
            } else {
                const reply = await onReact(row._id, emoji);
                if (!reply?.success) throw new Error();
            }
        } catch { setNotice("Couldn’t update the reaction. Try again."); }
    }
    async function copy() {
        try {
            await navigator.clipboard.writeText(copyText(selected));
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
        try {
            const signal = AbortSignal.timeout(20000);
            if (thread) {
                await groupRequest(url + "/delete", "POST", { ids, membership }, signal);
                syncGroupMessages(thread.id);
                syncGroupInbox();
            } else {
                const res = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/messages/" + peer + "/actions/delete",
                    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }), signal });
                if (!res.ok) throw new Error();
                if (session === generation()) eraseMessages({ peer, ids });
            }
            clear();
        } catch { setNotice("Couldn’t confirm deletion. Check the chat and try again."); }
        finally { setBusy(false); close(); }
    }

    const header = choosing && <header className="selection-bar" onKeyDown={e => { if (e.key === "Escape") clear(); }}>
        <button type="button" aria-label="Close selection" onClick={clear}><X/></button>
        <strong aria-live="polite">{selected.length} selected</strong>
        <button type="button" aria-label="Copy selected messages" title="Copy" onClick={copy}><Copy/></button>
        {removable(selected, viewer) && <button type="button" aria-label="Delete for everyone" title="Delete for everyone"
            onClick={() => setPopup({ mode: "delete" })}><Trash2/></button>}
    </header>;
    const overlays = <>
        {notice && <div className="action-notice" role="status">{notice}</div>}
        {popup?.mode === "options" && active && <Modal label="Message actions" className="bubble-actions" onDismiss={close}>
            <div role="group" aria-label="Reactions">
                {reactions.map(emoji => <button type="button" key={emoji} aria-label={"React " + emoji}
                    aria-pressed={summary(active, viewer).some(r => r.mine && r.emoji === emoji)}
                    onClick={() => react(active, emoji)}>{emoji}</button>)}
            </div>
            <button type="button" onClick={() => { toggle(idOf(active)); close(); }}><CheckSquare/>Select</button>
            {owns(active, viewer) ?
                <button className="danger" type="button" onClick={() => setPopup({ ...popup, mode: "delete" })}><Trash2/>Delete for everyone</button> :
                <button type="button" onClick={() => setPopup({ ...popup, mode: "report" })}><Flag/>Report message</button>}
            <button type="button" onClick={close}><X/>Cancel</button>
        </Modal>}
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
    return { header, overlays, open: Boolean(popup), choosing, selection, show, toggle, react };
}

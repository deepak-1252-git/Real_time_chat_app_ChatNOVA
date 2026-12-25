import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import Modal from "../media/Modal";
import Avatar from "../globalcomp/Avatar";
import MessageReportDialog from "../safety/MessageReportDialog";
import { postsApi } from "./postsApi";
import { usePrivateRead } from "./usePrivateRead";
import "../../styles/post-comments.css";

export default function PostComments({ post, onClose }) {
    const mentionHint = useId();
    const [cursors, setCursors] = useState([]);
    const before = cursors.at(-1);
    const path = post._id + "/comments";
    const read = useCallback(async signal => {
        const query = before ? "?" + new URLSearchParams({ before }) : "";
        return (await postsApi(path + query, { signal })).json();
    }, [path, before]);
    const [result, refresh] = usePrivateRead(["comments", post._id, before || ""], read, { background: true });
    const page = result?.value;
    const [draft, setDraft] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const request = useRef(null);
    const sendKey = useRef(null);
    const [removing, setRemoving] = useState(null);
    const [deleteId, setDeleteId] = useState(null);
    const [reportId, setReportId] = useState(null);
    const report = page?.items.find(item => item._id === reportId);

    useEffect(() => () => request.current?.abort(), []);

    async function change(suffix, method, body, onSuccess) {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true);
        setNotice("");
        const timer = window.setTimeout(() => controller.abort(), 12000);
        try {
            await postsApi(path + suffix, { method, signal: controller.signal,
                ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
            await refresh();
            onSuccess();
        } catch (error) {
            refresh();
            setNotice(error.status ? error.message : "Could not confirm the change. Check your connection and try again.");
        } finally {
            window.clearTimeout(timer);
            setRemoving(null);
            request.current = null;
            setBusy(false);
        }
    }

    function publish(event) {
        event.preventDefault();
        const text = draft.trim();
        if (!text || !page?.enabled || request.current) return;
        if (sendKey.current?.text !== text) sendKey.current = { text, requestId: crypto.randomUUID() };
        change("", "POST", sendKey.current, () => {
            sendKey.current = null;
            setDraft("");
            setCursors([]);
            setNotice("Comment posted.");
        });
    }

    function turnComments() {
        const enabled = !page.enabled;
        change("/settings", "PUT", { enabled }, () => setNotice(enabled ? "Comments turned on." : "Comments turned off."));
    }

    function remove(id) {
        if (request.current) return;
        setRemoving(id);
        change("/" + id, "DELETE", null, () => { setDeleteId(null); setNotice("Comment deleted."); });
    }

    async function submitReport(body, signal) {
        const response = await postsApi(path + "/" + reportId + "/reports", { method: "POST", signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return response.json();
    }

    return <Modal className="post-sheet post-comments" label="Comments" onDismiss={onClose}>
        <header><h2>Comments</h2>
            <button type="button" aria-label="Close comments" onClick={onClose}><X size={20}/></button>
        </header>
        <div className="post-sheet-body">
            <p className="comment-post-label" dir="auto">{post.caption || post.alt}</p>
            {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading comments…" : "Reconnect to view comments.")}</p>}
            {result?.retry && <button type="button" onClick={refresh}>Retry comments</button>}
            {page && <>
                {page.isOwner && <button type="button" className="comment-setting" disabled={busy} onClick={turnComments}>
                    {page.enabled ? "Turn off comments" : "Turn on comments"}</button>}
                {page.items.length === 0 && <p className="comment-empty">{before ? "No older comments." : "No comments yet."}</p>}
                {page.items.length > 0 && <ul aria-label="Comments on this post">{page.items.filter(item => item._id !== removing).map(item =>
                    <li key={item._id}>
                        <Avatar name={item.username} size={32}/>
                        <div>
                            <div className="comment-byline"><strong dir="auto">{item.username}</strong>
                                <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></div>
                            <p className="comment-text" dir="auto">{item.text}</p>
                            <div className="comment-actions">
                                {!item.mine && <button type="button" onClick={() => setReportId(item._id)}>Report comment</button>}
                                {(item.mine || page.isOwner) && (deleteId === item._id ? <>
                                    <button type="button" className="post-danger" disabled={busy} onClick={() => remove(item._id)}>Confirm delete</button>
                                    <button type="button" disabled={busy} onClick={() => setDeleteId(null)}>Cancel</button>
                                </> : <button type="button" onClick={() => setDeleteId(item._id)}>Delete comment</button>)}
                            </div>
                        </div>
                    </li>)}</ul>}
                <nav className="comment-actions" aria-label="Comment pages">
                    {before && <button type="button" onClick={() => setCursors(values => values.slice(0, -1))}>Newer comments</button>}
                    {page.next && <button type="button" onClick={() => setCursors(values => [...values, page.next])}>Older comments</button>}
                </nav>
            </>}
        </div>
        {notice && <p className="comment-notice" role="status">{notice}</p>}
        {page && (page.enabled ? <form onSubmit={publish}>
            <textarea aria-label="Write a comment" placeholder="Add a comment…" aria-describedby={mentionHint}
                rows={1} maxLength={500} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)}/>
            <button type="submit" title="Post comment" aria-label="Post comment" disabled={busy || !draft.trim()}><Send size={18}/></button>
            <small id={mentionHint}>Mention someone with @ and their exact username.</small>
        </form> : <p className="comment-notice">Comments are turned off for this post.</p>)}
        {report && <MessageReportDialog message={report} source="comment" onReport={submitReport} onClose={() => setReportId(null)} />}
    </Modal>;
}

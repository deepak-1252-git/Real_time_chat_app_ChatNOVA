import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import MessageReportDialog from "../safety/MessageReportDialog";
import { postsApi } from "./postsApi";
import { usePrivateRead } from "./usePrivateRead";
import "../../styles/social-dialog.css";
import "../../styles/post-comments.css";

function CommentsDialog({ post, onClose }) {
    const dialog = useRef(null);
    const heading = useId();
    const mentionHint = useId();
    const [cursors, setCursors] = useState([]);
    const before = cursors.at(-1);
    const path = post._id + "/comments";
    const read = useCallback(async signal => {
        const query = before ? "?" + new URLSearchParams({ before }) : "";
        return (await postsApi(path + query, { signal })).json();
    }, [path, before]);
    const [result, refresh] = usePrivateRead(["comments", post._id, before || ""], read);
    const page = result?.value;
    const [draft, setDraft] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const request = useRef(null);
    const sendKey = useRef(null);
    const [deleteId, setDeleteId] = useState(null);
    const [reportId, setReportId] = useState(null);
    const report = page?.items.find(item => item._id === reportId);

    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        el.querySelector("h2").focus();
        return () => { request.current?.abort(); el.close(); };
    }, []);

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
            onSuccess();
        } catch (error) {
            setNotice(error.status ? error.message : "Could not confirm the change. Check your connection and try again.");
        } finally {
            window.clearTimeout(timer);
            request.current = null;
            setBusy(false);
            refresh();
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
        change("/" + id, "DELETE", null, () => { setDeleteId(null); setNotice("Comment deleted."); });
    }

    async function submitReport(body, signal) {
        const response = await postsApi(path + "/" + reportId + "/reports", { method: "POST", signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return response.json();
    }

    return createPortal(<dialog className="social-center post-comments" ref={dialog} aria-labelledby={heading}
        onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
        <header><h2 id={heading} tabIndex={-1}>Comments</h2>
            <button type="button" onClick={onClose}>Close comments</button></header>
        <p className="comment-post-label">{post.caption || post.alt}</p>
        {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading comments…" : "Reconnect to view comments.")}</p>}
        {result?.retry && <button type="button" onClick={refresh}>Retry comments</button>}
        {notice && <p role="status">{notice}</p>}
        {page && <>
            {page.enabled ? <form onSubmit={publish}>
                <label>Write a comment<textarea aria-describedby={mentionHint} rows={2} maxLength={500} value={draft} disabled={busy}
                    onChange={event => setDraft(event.target.value)} /></label>
                <small id={mentionHint}>To mention someone who can see this post, type @ followed by their exact username, including capitals.</small>
                <button className="social-primary" type="submit" disabled={busy || !draft.trim()}>Post comment</button>
            </form> : <p>Comments are turned off for this post.</p>}
            {page.isOwner && <button type="button" disabled={busy} onClick={turnComments}>
                {page.enabled ? "Turn off comments" : "Turn on comments"}</button>}
            {page.items.length === 0 && <p>{before ? "No older comments." : "No comments yet."}</p>}
            {page.items.length > 0 && <ul aria-label="Comments on this post">{page.items.map(item =>
                <li key={item._id}>
                    <div className="comment-byline"><strong>{item.username}</strong>
                        <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></div>
                    <p className="comment-text">{item.text}</p>
                    <div className="comment-actions">
                        {!item.mine && <button type="button" onClick={() => setReportId(item._id)}>Report comment</button>}
                        {(item.mine || page.isOwner) && (deleteId === item._id ? <>
                            <button type="button" disabled={busy} onClick={() => remove(item._id)}>Confirm delete</button>
                            <button type="button" disabled={busy} onClick={() => setDeleteId(null)}>Cancel</button>
                        </> : <button type="button" onClick={() => setDeleteId(item._id)}>Delete comment</button>)}
                    </div>
                </li>)}</ul>}
            <nav className="comment-actions" aria-label="Comment pages">
                {before && <button type="button" onClick={() => setCursors(values => values.slice(0, -1))}>Newer comments</button>}
                {page.next && <button type="button" onClick={() => setCursors(values => [...values, page.next])}>Older comments</button>}
            </nav>
        </>}
        {report && <MessageReportDialog message={report} source="comment" onReport={submitReport} onClose={() => setReportId(null)} />}
    </dialog>, document.body);
}

export default function PostComments({ post }) {
    const [open, setOpen] = useState(false);
    const trigger = useRef(null);
    function close() {
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
    return <>
        <button type="button" ref={trigger} aria-haspopup="dialog" onClick={() => setOpen(true)}>Comments</button>
        {open && <CommentsDialog post={post} onClose={close} />}
    </>;
}

import { useMutation, useMutationState } from "@tanstack/react-query";
import { cache, generation, updatePost } from "../../cache/client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import CommentEditor from "./CommentEditor";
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
        const query = "?" + new URLSearchParams({ sync: "1", ...(before && { before }) });
        return (await postsApi(path + query, { signal })).json();
    }, [path, before]);
    const [result, refresh] = usePrivateRead(["comments", post._id, before || ""], read, { background: true });
    const page = result?.value;
    const [draft, setDraft] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const request = useRef(null);
    const bodyRef = useRef(null);
    const session = generation();
    const mutationKey = ["publish-comment", session, post._id];
    const sends = useMutationState({ filters: { mutationKey }, select: mutation => ({ entry: mutation, state: mutation.state }) });
    const pending = sends.filter(mutation => ["pending", "error"].includes(mutation.state.status) &&
        !page?.items.some(row => row.mine && row.requestId === mutation.state.variables.requestId)).reverse();
    const publisher = useMutation({
        mutationKey, retry: false, gcTime: 300000,
        // Preserve device order without locking the composer on a slow request.
        scope: { id: mutationKey.join("/") },
        mutationFn: async body => {
            if (generation() !== session) throw Error("Session changed.");
            const result = await postsApi(path, { method: "POST", signal: AbortSignal.timeout(15000),
                headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const { id } = await result.json();
            if (!id) throw Error("Unconfirmed comment.");
            return id;
        },
        onSuccess(id, body) {
            if (generation() !== session) return;
            const username = cache.getQueryData(["me"])?.username || "You";
            cache.setQueryData(["comments", post._id, ""], data => {
                if (!data?.items || data.items.some(row => row._id === id)) return data;
                const own = { ...body, username, _id: id, mine: true, createdAt: new Date().toISOString() };
                return { ...data, etag: null, items: [own, ...data.items] };
            });
            updatePost(post._id, row => Number.isFinite(row.commentCount) ? { commentCount: row.commentCount + 1 } : {});
            void cache.invalidateQueries({ queryKey: ["comments", post._id, ""] });
        },
        onError() {
            if (generation() === session) void cache.invalidateQueries({ queryKey: ["comments", post._id] });
        }
    });
    function discard(mutation) { cache.getMutationCache().remove(mutation.entry); }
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
        publisher.mutate({ text, requestId: crypto.randomUUID() });
        setDraft("");
        setNotice("");
        setCursors([]);
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        event.currentTarget.querySelector("textarea")?.focus({ preventScroll: true });
    }

    function turnComments() {
        const enabled = !page.enabled;
        change("/settings", "PUT", { enabled }, () => setNotice(enabled ? "Comments turned on." : "Comments turned off."));
    }

    function remove(id) {
        if (request.current) return;
        setRemoving(id);
        change("/" + id, "DELETE", null, () => { setDeleteId(null); setNotice("Comment deleted.");
            updatePost(post._id, row => Number.isFinite(row.commentCount) ?
                { commentCount: Math.max(0, row.commentCount - 1) } : {}); });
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
        <div className="post-sheet-body" ref={bodyRef}>
            <p className="comment-post-label" dir="auto">{post.caption || post.alt}</p>
            {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading comments…" : "Reconnect to view comments.")}</p>}
            {result?.retry && <button type="button" onClick={refresh}>Retry comments</button>}
            {page && <>
                {page.isOwner && <button type="button" className="comment-setting" disabled={busy} onClick={turnComments}>
                    {page.enabled ? "Turn off comments" : "Turn on comments"}</button>}
                {!before && pending.length > 0 && <ul aria-live="polite" aria-label="Sending comments">
                    {pending.map(mutation => {
                        const { variables, error, isPaused } = mutation.state;
                        return <li key={variables.requestId}>
                            <Avatar name={cache.getQueryData(["me"])?.username || "You"} size={32}/>
                            <div><strong>You</strong><p className="comment-text" dir="auto">{variables.text}</p>
                                {error ? <div className="comment-actions">
                                    <small role="alert">{error.status ? error.message : "Couldn’t confirm comment."}</small>
                                    <button type="button" disabled={!page.enabled} onClick={() => {
                                        discard(mutation); publisher.mutate(variables);
                                    }}>Retry</button>
                                    <button type="button" onClick={() => discard(mutation)}>Discard</button>
                                </div> : <small>{isPaused && !navigator.onLine ? "Waiting for connection…" : "Sending…"}</small>}
                            </div>
                        </li>;
                    })}
                </ul>}
                {page.items.length === 0 && (before || !pending.length) && <p className="comment-empty">{before ? "No older comments." : "No comments yet."}</p>}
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
            <CommentEditor path={path} busy={busy} draft={draft} setDraft={setDraft} hint={mentionHint}/>
            <button type="submit" onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} title="Post comment" aria-label="Post comment" disabled={busy || !draft.trim()}><Send size={18}/></button>
            <small id={mentionHint}>Mention someone with @ and their exact username.</small>
        </form> : <p className="comment-notice">Comments are turned off for this post.</p>)}
        {report && <MessageReportDialog message={report} source="comment" onReport={submitReport} onClose={() => setReportId(null)} />}
    </Modal>;
}

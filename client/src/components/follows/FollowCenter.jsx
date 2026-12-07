import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import ProfilePosts from "../social/ProfilePosts";
import SharedIntro from "../social/SharedIntro";
import Avatar from "../globalcomp/Avatar";
import socket from "../../socket";
import { followRequest } from "./api";
import "../../styles/follows.css";

const labels = { requests: "Requests", followers: "Followers", following: "Following", sent: "Sent" };
const empty = { requests: "No incoming follow requests.", followers: "No approved followers yet.",
    following: "You aren’t following anyone yet.", sent: "No pending requests sent." };
const removeLabel = { requests: "Decline", sent: "Cancel request", followers: "Remove follower", following: "Unfollow" };

function FollowPage({ view, before, onOlder, onNewer }) {
    const pending = useRef(null);
    const mounted = useRef(false);
    const listHeading = useRef(null);
    const [openPosts, setOpenPosts] = useState(null);
    const [openIntro, setOpenIntro] = useState(null);
    const [page, setPage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        pending.current?.abort();
        const controller = new AbortController();
        pending.current = controller;
        setError(""); setLoading(true);
        try {
            const query = new URLSearchParams({ view });
            if (before) query.set("before", before);
            const data = await followRequest("?" + query, "GET", controller.signal);
            if (!controller.signal.aborted) setPage(data);
        } catch (err) {
            if (!controller.signal.aborted) { setPage(null); setError(err.message || "Could not load the list."); }
        } finally { if (!controller.signal.aborted) setLoading(false); }
    }, [view, before]);

    useEffect(() => {
        mounted.current = true;
        function refresh() { if (!document.hidden) load(); }
        refresh();
        socket.on("followsChanged", refresh);
        socket.on("connect", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            mounted.current = false;
            pending.current?.abort();
            socket.off("followsChanged", refresh); socket.off("connect", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [load]);

    async function act(row, approve) {
        if (saving) return;
        setSaving(true); setNotice("");
        try {
            if (approve) await followRequest("/" + row.id + "/approve", "PUT");
            else await followRequest("/" + row.id + "?status=" + row.status, "DELETE");
            if (mounted.current) setNotice(approve ? "Follow request approved." : ({
                requests: "Request declined.", sent: "Request canceled.", followers: "Follower removed.", following: "Unfollowed."
            })[view]);
        } catch (err) {
            if (mounted.current) setNotice(err.message || "Could not confirm. Check the current list.");
        } finally {
            if (mounted.current) { setSaving(false); load(); listHeading.current?.focus({ preventScroll: true }); }
        }
    }
    return <>
        <div className="follow-tools"><h3 tabIndex={-1} ref={listHeading}>{labels[view]}</h3>
            <button type="button" disabled={saving || loading} onClick={load}>Refresh</button></div>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {loading && !page && <p role="status">Loading…</p>}
        {page?.items.length === 0 && <p>{before ? "No more people on this page." : empty[view]}</p>}
        {Boolean(page?.items.length) && <ul aria-label={labels[view]}>
            {page.items.map(row => <li key={row.id}>
                <div className="follow-person"><Avatar src={row.profilePicture} name={row.username} size={36} />
                    <strong>{row.username}</strong></div>
                <div className="follow-actions">
                    {view === "following" && <button type="button" aria-expanded={openIntro === row.id}
                        aria-label={(openIntro === row.id ? "Hide" : "View") + " intro from " + row.username}
                        onClick={() => setOpenIntro(openIntro === row.id ? null : row.id)}>
                        {openIntro === row.id ? "Hide intro" : "View intro"}</button>}
                    {view === "following" && <button type="button" aria-expanded={openPosts === row.id}
                        aria-label={(openPosts === row.id ? "Hide" : "View") + " posts from " + row.username}
                        onClick={() => setOpenPosts(openPosts === row.id ? null : row.id)}>
                        {openPosts === row.id ? "Hide posts" : "View posts"}</button>}
                    {view === "requests" && <button type="button" className="follow-primary" disabled={saving} onClick={() => act(row,true)}>Approve</button>}
                    <button type="button" disabled={saving} onClick={() => act(row,false)}>{removeLabel[view]}</button>
                </div>
                {view === "following" && openPosts === row.id && <ProfilePosts owner={row.userId} />}
                {view === "following" && openIntro === row.id && <SharedIntro owner={row.userId} />}
            </li>)}
        </ul>}
        <div className="follow-pages">
            {before && <button type="button" disabled={saving} onClick={onNewer}>Newer</button>}
            {page?.next && <button type="button" disabled={saving} onClick={() => onOlder(page.next)}>Older</button>}
        </div>
    </>;
}

export default function FollowCenter({ onClose }) {
    const modal = useRef(null), heading = useRef(null);
    const [view, setView] = useState("requests");
    const [cursors, setCursors] = useState([]);
    const before = cursors.at(-1) || "";
    useEffect(() => {
        const panel = modal.current;
        panel.showModal();
        heading.current.focus();
        return () => panel.close();
    }, []);
    return <dialog className="follow-center" ref={modal} aria-labelledby="follow-title"
        onCancel={e => { e.preventDefault(); onClose(); }}>
        <header><h2 id="follow-title" tabIndex={-1} ref={heading}>Follows</h2>
            <button type="button" aria-label="Close follows" onClick={onClose}><X size={18} aria-hidden="true" /></button></header>
        <div className="follow-views" role="group" aria-label="Follow lists">
            {Object.entries(labels).map(([key,label]) => <button type="button" key={key} aria-pressed={key === view}
                onClick={() => { setView(key); setCursors([]); }}>{label}</button>)}
        </div>
        <FollowPage key={view + before} view={view} before={before}
            onOlder={cursor => setCursors(values => [...values,cursor])} onNewer={() => setCursors(values => values.slice(0,-1))} />
    </dialog>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import { usePrivateRead } from "../social/usePrivateRead";
import "../../styles/follows.css";
import "../../styles/activity.css";

const events = ["safetyChanged", "connectionRequestReceived", "connectionAccepted", "connectionRemoved", "directoryChanged"];
const categories = {
    requests: { label: "Requests", heading: "Incoming requests", empty: "No pending requests.", action: "Review requests" },
    comments: { label: "Post comments", heading: "Comments from the last 30 days", empty: "No recent comment activity.", action: "View comments" },
    mentions: { label: "Mentions", heading: "Mentions from the last 30 days", empty: "No recent mentions.", action: "View mentions" }
};
const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const requestName = kind => kind === "follow" ? "follow request" : "connection request";

async function request(path, signal, method = "GET") {
    const response = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/" + path, { signal, method, cache: "no-store" });
    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const error = new Error(data.message || "Activity unavailable.");
        error.status = response.status;
        throw error;
    }
    return response.status === 204 ? null : response.json();
}

function useActivity(path) {
    const read = useCallback(signal => request("v1/activity/" + path, signal), [path]);
    return usePrivateRead(read, events);
}

function ReadStatus({ result, retry }) {
    return <>
        <p role="status">{result?.message || (navigator.onLine ? "Loading activity…" : "Reconnect to view activity.")}</p>
        {result?.retry && <button type="button" onClick={retry}>Retry activity</button>}
    </>;
}

function commentSummary(count, view) {
    if (view === "mentions") return count === 1 ? "1 mention on a post" : count + " mentions on a post";
    return count === 1 ? "1 comment on your post" : count + " comments on your post";
}

function ActivityPage({ view, before, open, older, newer }) {
    const [result, refresh] = useActivity(view + (before ? "?" + new URLSearchParams({ before }) : ""));
    const page = result?.value;
    if (!page) return <ReadStatus result={result} retry={refresh} />;
    const requests = view === "requests";
    return <>
        <div className="follow-tools">
            <h3>{categories[view].heading}</h3>
            <button type="button" onClick={refresh}>Refresh</button>
        </div>
        {page.items.length === 0 && <p>{categories[view].empty}</p>}
        <ul className="activity-list">{page.items.map(item => <li key={item._id}>
            <div>{requests ? <><strong>{item.username}</strong><span>
                {item.requests.length === 2 ? "Follow and connection requests" : requestName(item.requests[0].kind)}
            </span></> : <strong>{commentSummary(item.count, view)}</strong>}
                <time dateTime={item.createdAt}>{formatTime.format(new Date(item.createdAt))}</time>
            </div>
            <button type="button" onClick={() => open(item._id)}>{categories[view].action}</button>
        </li>)}</ul>
        <nav aria-label="Activity pages" className="follow-pages">
            {before && <button type="button" onClick={newer}>Newer activity</button>}
            {page.next && <button type="button" onClick={() => older(page.next)}>Older activity</button>}
        </nav>
    </>;
}

function ActivityDetail({ view, id, back, before, newer, older }) {
    const path = view + "/" + id + (before ? "?" + new URLSearchParams({ before }) : "");
    const [result, refresh] = useActivity(path);
    const detail = result?.value;
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const change = useRef(null);
    useEffect(() => () => change.current?.abort(), []);

    async function decide(entry, accept) {
        if (change.current) return;
        const controller = new AbortController();
        change.current = controller;
        setBusy(true); setNotice("");
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
            const current = await request("v1/activity/" + path, controller.signal);
            if (!current.requests.some(row => row.id === entry.id && row.kind === entry.kind)) throw new Error("Request no longer available.");
            const follow = entry.kind === "follow";
            const endpoint = follow ? "follows/" + entry.id + (accept ? "/approve" : "?status=pending")
                : "connections/" + entry.id + (accept ? "/accept" : "/reject");
            await request(endpoint, controller.signal, follow && !accept ? "DELETE" : "PUT");
            if (current.requests.length === 1) { back(accept ? "Request approved." : "Request declined."); return; }
            setNotice(accept ? "Request approved." : "Request declined.");
        } catch (err) { setNotice(err.status || !controller.signal.aborted ? err.message : "Could not confirm the change. Check activity again."); }
        finally { clearTimeout(timer); change.current = null; setBusy(false); refresh(); }
    }
    return <>
        <button type="button" onClick={() => back("")}>Back to activity</button>
        {notice && <p role="status">{notice}</p>}
        {!detail ? <ReadStatus result={result} retry={refresh} /> : view === "requests" ? <>
            <h3>{detail.username}</h3>
            <ul>{detail.requests.map(entry => <li key={entry.kind}>
                <strong>{entry.kind === "follow" ? "Follow request" : "Connection request"}</strong>
                <div className="follow-actions">{[true, false].map(accept => <button type="button" key={String(accept)}
                    disabled={busy} aria-label={(accept ? "Approve " : "Decline ") + requestName(entry.kind)}
                    onClick={() => decide(entry, accept)}>{accept ? "Approve" : "Decline"}</button>)}</div>
            </li>)}</ul>
        </> : <>
            <h3>{view === "mentions" ? "Comments that mention you" : "Latest comments on your post"}</h3>
            <ul className="activity-list">{detail.comments.map(row => <li key={row._id}><div>
                <strong>{row.username}</strong><time dateTime={row.createdAt}>{formatTime.format(new Date(row.createdAt))}</time>
                <p>{row.text}</p>
            </div></li>)}</ul>
            <a className="activity-post" href={"/posts/" + detail.postId} target="_blank" rel="noopener noreferrer">Open post in a new tab</a>
        </>}
        {view === "mentions" && <nav className="follow-pages" aria-label="Mention pages">
            {before && <button type="button" onClick={newer}>Newer mentions</button>}
            {detail?.next && <button type="button" onClick={() => older(detail.next)}>Older mentions</button>}
        </nav>}
    </>;
}

export default function ActivityInbox({ onClose }) {
    const [view, setView] = useState("requests");
    const [id, setId] = useState(null);
    const [detailPages, setDetailPages] = useState([]);
    const [pages, setPages] = useState([]);
    const [notice, setNotice] = useState("");
    const dialog = useRef(null);
    const before = pages.at(-1) || "";
    const detailBefore = detailPages.at(-1) || "";
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => el.close();
    }, []);
    useEffect(() => {
        dialog.current.querySelector("h2").focus();
        dialog.current.scrollTop = 0;
    }, [view, id, before, detailBefore]);
    function choose(next) { setId(null); setPages([]); setNotice(""); setView(next); }
    return <dialog ref={dialog} className="follow-center activity-inbox" aria-labelledby="activity-title"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <header><h2 id="activity-title" tabIndex={-1}>Activity</h2>
            <button type="button" aria-label="Close activity" onClick={onClose}><X size={18} aria-hidden="true" /></button></header>
        {id ? <ActivityDetail key={id + detailBefore} view={view} id={id} before={detailBefore}
            older={cursor => setDetailPages(prev => [...prev, cursor])} newer={() => setDetailPages(prev => prev.slice(0, -1))}
            back={message => { setNotice(message); setId(null); }} /> : <>
            <nav className="activity-views" aria-label="Activity categories">{Object.keys(categories).map(kind =>
                <button type="button" key={kind} aria-pressed={kind === view} onClick={() => choose(kind)}>
                    {categories[kind].label}
                </button>)}</nav>
            {notice && <p role="status">{notice}</p>}
            <ActivityPage key={view + before} view={view} before={before} open={selected => { setNotice(""); setDetailPages([]); setId(selected); }}
                older={cursor => setPages(prev => [...prev, cursor])} newer={() => setPages(prev => prev.slice(0, -1))} />
        </>}
    </dialog>;
}

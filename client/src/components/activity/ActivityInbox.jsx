import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    ArrowLeft, AtSign, Bell, CheckCheck, Flag, Heart, MessageCircle,
    PhoneMissed, RefreshCw, ShieldAlert, Sparkles, UserCheck, UserPlus, Users
} from "lucide-react";
import { snapshotFetch } from "../../cache/conditional";
import { refresh as refreshCache } from "../../cache/client";
import { postPath } from "../../auth/postLinks";
import { usePrivateRead } from "../social/usePrivateRead";
import Avatar from "../globalcomp/Avatar";
import "../../styles/activity.css";

const tabs = [
    ["all", "All"],
    ["unread", "Unread"],
    ["requests", "Requests"],
    ["comments", "Comments"],
    ["mentions", "Mentions"]
];

const legacyCategories = {
    requests: { heading: "Incoming requests", empty: "No pending requests.", action: "Review" },
    comments: { heading: "Comments from the last 30 days", empty: "No recent comment activity.", action: "View comments" },
    mentions: { heading: "Mentions from the last 30 days", empty: "No recent mentions.", action: "View mentions" }
};

const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

async function request(path, signal, method = "GET") {
    const response = await snapshotFetch((import.meta.env.VITE_API_URL || "") + "/api/" + path, { signal, method, cache: "no-store" });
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
    return usePrivateRead(["activity", path], read);
}

function ReadStatus({ result, retry }) {
    return <div className="activity-empty" role="status">
        <strong>{result?.message || (navigator.onLine ? "Loading activity…" : "Reconnect to view activity.")}</strong>
        {result?.retry && <button type="button" onClick={retry}>Try again</button>}
    </div>;
}

function commentSummary(count, view) {
    if (view === "mentions") return count === 1 ? "1 mention on a post" : count + " mentions on a post";
    return count === 1 ? "1 comment on your post" : count + " comments on your post";
}

function TypeIcon({ type }) {
    const map = {
        connection_request: UserPlus,
        connection_accept: UserCheck,
        like: Heart,
        comment: MessageCircle,
        mention: AtSign,
        story_reaction: Sparkles,
        group_add: Users,
        missed_call: PhoneMissed,
        report_update: Flag,
        security: ShieldAlert
    };
    const Icon = map[type] || Bell;
    return <span className={"activity-badge activity-type-" + type} aria-hidden="true"><Icon size={14}/></span>;
}

function NotificationCopy({ item }) {
    const name = item.username || "Someone";
    const others = Math.max(0, (item.actorCount || 1) - 1);
    switch (item.type) {
        case "connection_request":
            return <><strong>{name}</strong> sent you a connection request.</>;
        case "connection_accept":
            return <><strong>{name}</strong> accepted your connection request.</>;
        case "like":
            return <>
                <strong>{name}</strong>
                {others > 0 && <> and <strong>{others} {others === 1 ? "other" : "others"}</strong></>}
                {" liked your post."}
            </>;
        case "comment":
            return <><strong>{name}</strong> commented on your post.</>;
        case "mention":
            return <><strong>{name}</strong> mentioned you in a comment.</>;
        case "story_reaction":
            return <><strong>{name}</strong> reacted to your story.</>;
        case "group_add":
            return <><strong>{name}</strong> invited you to <strong>{item.label || "a private group"}</strong>.</>;
        case "missed_call":
            return <>Missed {item.label === "video" ? "video" : "audio"} call from <strong>{name}</strong>.</>;
        case "report_update":
            return <>Update on your report{item.label ? ` · ${item.label.replace(/_/g, " ")}` : ""}.</>;
        case "security":
            return <>New sign-in{item.label ? ` from ${item.label}` : " on your account"}.</>;
        default:
            return <>New activity update.</>;
    }
}

function NotificationFeed({ filter, before, older, newer, onOpenItem, onUnreadSync }) {
    const query = new URLSearchParams();
    if (filter === "unread") query.set("filter", "unread");
    if (before) query.set("before", before);
    const path = "notifications" + (query.size ? "?" + query : "");
    const [result, refresh] = useActivity(path);
    const page = result?.value;

    useEffect(() => {
        if (typeof page?.unreadCount === "number") onUnreadSync(page.unreadCount);
    }, [page?.unreadCount, onUnreadSync]);

    if (!page) return <ReadStatus result={result} retry={refresh}/>;

    return <>
        {page.items.length === 0 ? <div className="activity-empty">
            <Bell size={28} aria-hidden="true"/>
            <strong>{filter === "unread" ? "You’re all caught up." : "No activity yet."}</strong>
            <span>Connection requests, likes, comments, mentions, group invites, missed calls and security alerts appear here.</span>
        </div> : <ul className="activity-list">
            {page.items.map(item => <li key={item._id} className={item.read ? "" : "is-unread"}>
                <button type="button" className="activity-row" onClick={() => onOpenItem(item)}>
                    <div className="activity-visual">
                        {item.actor ? <Avatar name={item.username || "User"} src={item.profilePicture} size={42}/> :
                            <span className="activity-system-avatar" aria-hidden="true">
                                {item.type === "security" ? <ShieldAlert size={20}/> : <Flag size={20}/>}
                            </span>}
                        <TypeIcon type={item.type}/>
                    </div>
                    <div className="activity-copy">
                        <p><NotificationCopy item={item}/></p>
                        <time dateTime={item.createdAt}>{formatTime.format(new Date(item.createdAt))}</time>
                    </div>
                    {!item.read && <span className="activity-unread-dot" aria-label="Unread"/>}
                </button>
            </li>)}
        </ul>}
        {(before || page.next) && <nav aria-label="Activity pages" className="activity-pages">
            {before && <button type="button" onClick={newer}>Newer</button>}
            {page.next && <button type="button" onClick={() => older(page.next)}>Older</button>}
        </nav>}
    </>;
}

function LegacyActivityPage({ view, before, open, older, newer }) {
    const [result, refresh] = useActivity(view + (before ? "?" + new URLSearchParams({ before }) : ""));
    const page = result?.value;
    if (!page) return <ReadStatus result={result} retry={refresh}/>;
    const requests = view === "requests";
    return <>
        {page.items.length === 0 ? <div className="activity-empty">
            <Bell size={28} aria-hidden="true"/>
            <strong>{legacyCategories[view].empty}</strong>
        </div> : <ul className="activity-list activity-legacy-list">{page.items.map(item => <li key={item._id}>
            <div className="activity-legacy-row">
                <div>
                    {requests ? <><strong>{item.username}</strong><span>Connection request</span></> :
                        <strong>{commentSummary(item.count, view)}</strong>}
                    <time dateTime={item.createdAt}>{formatTime.format(new Date(item.createdAt))}</time>
                </div>
                <button type="button" onClick={() => open(item._id)}>{legacyCategories[view].action}</button>
            </div>
        </li>)}</ul>}
        {(before || page.next) && <nav aria-label="Activity pages" className="activity-pages">
            {before && <button type="button" onClick={newer}>Newer</button>}
            {page.next && <button type="button" onClick={() => older(page.next)}>Older</button>}
        </nav>}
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
            const endpoint = "connections/" + entry.id + (accept ? "/accept" : "/reject");
            await request(endpoint, controller.signal, "PUT");
            refreshCache("activity");
            if (current.requests.length === 1) { back(accept ? "Request approved." : "Request declined."); return; }
            setNotice(accept ? "Request approved." : "Request declined.");
        } catch (err) { setNotice(err.status || !controller.signal.aborted ? err.message : "Could not confirm the change. Check activity again."); }
        finally { clearTimeout(timer); change.current = null; setBusy(false); refresh(); }
    }

    return <div className="activity-detail">
        <button type="button" className="activity-back-inline" onClick={() => back("")}>
            <ArrowLeft size={16}/> Back to {view}
        </button>
        {notice && <p className="activity-notice" role="status">{notice}</p>}
        {!detail ? <ReadStatus result={result} retry={refresh}/> : view === "requests" ? <>
            <h3>{detail.username}</h3>
            <ul className="activity-list activity-legacy-list">{detail.requests.map(entry => <li key={entry.kind}>
                <div className="activity-legacy-row">
                    <strong>Connection request</strong>
                    <div className="activity-decision-actions">
                        <button type="button" className="activity-primary" disabled={busy}
                            aria-label="Approve connection request" onClick={() => decide(entry, true)}>Approve</button>
                        <button type="button" disabled={busy}
                            aria-label="Decline connection request" onClick={() => decide(entry, false)}>Decline</button>
                    </div>
                </div>
            </li>)}</ul>
        </> : <>
            <h3>{view === "mentions" ? "Comments that mention you" : "Latest comments on your post"}</h3>
            <ul className="activity-list activity-legacy-list">{detail.comments.map(row => <li key={row._id}>
                <div className="activity-comment-row">
                    <div><strong>{row.username}</strong><time dateTime={row.createdAt}>{formatTime.format(new Date(row.createdAt))}</time></div>
                    <p>{row.text}</p>
                </div>
            </li>)}</ul>
            <a className="activity-post" href={"/posts/" + detail.postId} target="_blank" rel="noopener noreferrer">Open post</a>
        </>}
        {view === "mentions" && (before || detail?.next) && <nav className="activity-pages" aria-label="Mention pages">
            {before && <button type="button" onClick={newer}>Newer mentions</button>}
            {detail?.next && <button type="button" onClick={() => older(detail.next)}>Older mentions</button>}
        </nav>}
    </div>;
}

export default function ActivityInbox({ onBack, onProfile, onGroup, onOpen }) {
    const navigate = useNavigate();
    const [view, setView] = useState("all");
    const [id, setId] = useState(null);
    const [detailPages, setDetailPages] = useState([]);
    const [pages, setPages] = useState([]);
    const [notice, setNotice] = useState("");
    const [marking, setMarking] = useState(false);
    const [unreadCount, setUnreadCount] = useState(0);
    const back = useRef(null);
    const before = pages.at(-1) || "";
    const detailBefore = detailPages.at(-1) || "";

    useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

    function choose(next) {
        setId(null);
        setPages([]);
        setDetailPages([]);
        setNotice("");
        setView(next);
    }

    async function markAllRead() {
        if (marking || unreadCount === 0) return;
        setMarking(true);
        setNotice("");
        try {
            await request("v1/activity/read", undefined, "PUT");
            setUnreadCount(0);
            refreshCache("activity");
            setNotice("All notifications marked as read.");
        } catch (err) {
            setNotice(err.message || "Could not mark notifications as read.");
        } finally {
            setMarking(false);
        }
    }

    async function handleOpenItem(item) {
        if (!item.read) {
            request("v1/activity/read/" + item._id, undefined, "PUT")
                .then(() => refreshCache("activity"))
                .catch(() => {});
        }
        if (["connection_request", "connection_accept", "missed_call"].includes(item.type) && item.actor) {
            onProfile?.(item.actor);
        } else if (["like", "comment", "mention"].includes(item.type) && postPath(item.target)) {
            navigate(postPath(item.target));
        } else if (item.type === "group_add" && item.target) {
            onGroup?.(item.target);
        } else if (item.type === "report_update") {
            onOpen?.("reports");
        } else if (item.type === "security") {
            onOpen?.("settings");
        }
    }

    const unified = view === "all" || view === "unread";

    return <main className="activity-view" aria-label="Activity">
        <header className="activity-bar">
            <button type="button" aria-label="Back from activity" ref={back} onClick={onBack}><ArrowLeft size={20}/></button>
            <strong>Activity</strong>
            {unreadCount > 0 && <span className="activity-count" aria-label={`${unreadCount} unread`}>{unreadCount}</span>}
            <div className="activity-bar-tools">
                <button type="button" className="activity-mark-all" disabled={marking || unreadCount === 0} onClick={markAllRead}>
                    <CheckCheck size={16} aria-hidden="true"/> {marking ? "Marking…" : "Mark all read"}
                </button>
                <button type="button" aria-label="Refresh activity" onClick={() => refreshCache("activity")}>
                    <RefreshCw size={17}/>
                </button>
            </div>
        </header>
        <div className="activity-content">
            {!id && <nav className="activity-views" aria-label="Activity filters">
                {tabs.map(([key, label]) => <button type="button" key={key}
                    aria-pressed={view === key} className={view === key ? "is-active" : ""}
                    onClick={() => choose(key)}>{label}</button>)}
            </nav>}
            {notice && <p className="activity-notice" role="status">{notice}</p>}
            {id ? <ActivityDetail key={id + detailBefore} view={view} id={id} before={detailBefore}
                older={cursor => setDetailPages(prev => [...prev, cursor])}
                newer={() => setDetailPages(prev => prev.slice(0, -1))}
                back={message => { setNotice(message); setId(null); }}/>
                : unified ? <NotificationFeed key={view + before} filter={view} before={before}
                    older={cursor => setPages(prev => [...prev, cursor])}
                    newer={() => setPages(prev => prev.slice(0, -1))}
                    onOpenItem={handleOpenItem} onUnreadSync={setUnreadCount}/>
                : <LegacyActivityPage key={view + before} view={view} before={before}
                    open={selected => { setNotice(""); setDetailPages([]); setId(selected); }}
                    older={cursor => setPages(prev => [...prev, cursor])}
                    newer={() => setPages(prev => prev.slice(0, -1))}/>}
        </div>
    </main>;
}

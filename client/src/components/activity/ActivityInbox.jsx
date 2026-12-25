import { useEffect, useRef } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
    ArrowLeft, AtSign, Bell, Flag, Heart, MessageCircle, PhoneMissed,
    ShieldAlert, Sparkles, UserCheck, UserPlus, Users
} from "lucide-react";
import { usePullToRefresh } from "../../hooks/usePullToRefresh";
import { authFetch } from "../../auth/webSession";
import { cache, generation } from "../../cache/client";
import { postPath } from "../../auth/postLinks";
import Avatar from "../globalcomp/Avatar";
import "../../styles/activity.css";

const api = (import.meta.env.VITE_API_URL || "") + "/api/v1/activity/";
const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

async function acknowledge(entries, epoch) {
    try {
        for (let offset = 0; offset < entries.length && generation() === epoch; offset += 100) {
            const response = await authFetch(api + "seen", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items: entries.slice(offset, offset + 100) })
            });
            if (!response.ok) break;
        }
    } finally {
        if (generation() === epoch) cache.invalidateQueries({ queryKey: ["activity"] });
    }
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

export default function ActivityInbox({ preview = false, onBack, onProfile, onGroup, onOpen }) {
    const navigate = useNavigate();
    const back = useRef(null);
    const seen = useRef(new Map());
    const query = useInfiniteQuery({
        queryKey: ["activity", "list"], initialPageParam: null,
        refetchOnMount: "always", gcTime: 0,
        queryFn: async ({ signal, pageParam }) => {
            const first = cache.getQueryData(["activity", "list"])?.pages[0];
            const params = pageParam ? { before: pageParam } : first?.sync ? { since: first.sync } : null;
            const suffix = params ? "?" + new URLSearchParams(params) : "";
            const res = await authFetch(api + "notifications" + suffix, { signal, cache: "no-store" });
            if (!res.ok) throw new Error("Could not refresh activity.");
            const page = await res.json();
            return page.unchanged ? { ...page, items: first.items } : page;
        },
        getNextPageParam: page => page.next || undefined
    });
    const list = useRef(null);
    const pull = usePullToRefresh(list, () => cache.invalidateQueries({ queryKey: ["activity"] }), "activity");
    const pages = query.data?.pages;
    const count = pages?.[0]?.unreadCount || 0;
    const items = pages?.flatMap(page => page.items) || [];
    useEffect(() => {
        if (!preview) back.current?.focus({ preventScroll: true });
    }, [preview]);
    useEffect(() => {
        const epoch = generation();
        const presented = seen.current;
        return () => {
            if (presented.size) acknowledge([...presented.values()], epoch).catch(() => {});
        };
    }, []);
    useEffect(() => {
        if (preview) return;
        for (const page of pages || []) for (const { _id, read, createdAt } of page.items) {
            if (!read) seen.current.set(_id, { _id, createdAt });
        }
    }, [pages, preview]);

    function onOpenItem(item) {
        if (["connection_request", "connection_accept", "missed_call"].includes(item.type) && item.actor) onProfile(item.actor);
        else if (["like", "comment", "mention"].includes(item.type) && postPath(item.target)) navigate("/chat?view=feed&post=" + item.target, { state: { fromActivity: true } });
        else if (item.type === "group_add" && item.target) onGroup(item.target);
        else if (item.type === "story_reaction" && /^[a-f0-9]{24}$/.test(item.target)) navigate("/stories/" + item.target);
        else if (item.type === "report_update") onOpen("reports");
        else if (item.type === "security") onOpen("settings");
    }

    return <main ref={list} className="activity-view" aria-label="Activity">
        <header className="activity-bar">
            <button type="button" aria-label="Back from activity" ref={back} onClick={onBack}><ArrowLeft size={20}/></button>
            <strong>Activity</strong>
            {count > 0 && <span className="activity-count" aria-label={count + " unread"}>{count}</span>}
        </header>
        <div className="activity-content">
            {pull.distance > 0 && <small role="status">{pull.ready ? "Release to refresh" : "Pull to refresh"}</small>}
            {(pull.pending || query.isFetching && !pages) && <p role="status">Loading activity…</p>}
            {query.isPaused && <p role="status">Reconnect to view activity.</p>}
            {query.isError && <button type="button" onClick={() => query.refetch()}>Retry activity</button>}
            {pages && !items.length && <div className="activity-empty">
                <Bell size={28} aria-hidden="true"/><strong>No activity yet.</strong>
                <span>New requests, likes and other updates will appear here.</span>
            </div>}
            <ul className="activity-list">
            {items.map(item => <li key={item._id} className={item.read ? "" : "is-unread"}>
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
        </ul>
            {query.hasNextPage && <button className="activity-more" type="button" disabled={query.isFetching}
                onClick={() => query.fetchNextPage()}>Show earlier activity</button>}
        </div>
    </main>;
}

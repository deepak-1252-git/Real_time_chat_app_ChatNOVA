import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import PostReportButton from "./PostReportButton";
import PostLinkActions from "./PostLinkActions";
import PostComments from "./PostComments";
import PostSaveButton from "./PostSaveButton";
import PostLikeButton from "./PostLikeButton";
import PostPhoto from "./PostPhoto";
import { followingFeed } from "./postsApi";
import { usePrivateRead } from "./usePrivateRead";
import "../../styles/follows.css";
import "../../styles/profile-posts.css";
import "../../styles/following-feed.css";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function FeedPage({ anchor, before, onOlder, onNewer, onLatest, onFind, onClose }) {
    const read = useCallback(async signal => {
        const query = new URLSearchParams();
        if (anchor.current) query.set("anchor", anchor.current);
        if (before) query.set("before", before);
        const page = await followingFeed(query, signal);
        if (!signal.aborted) anchor.current = page.anchor;
        return page;
    }, [anchor, before]);
    const [result, retry] = usePrivateRead(read);
    const page = result?.value;

    return <>
        <header className="feed-header">
            <h2 id="following-feed-title" tabIndex={-1}>Following feed</h2>
            <div className="feed-controls">
                <a className="feed-stories" href="/stories" target="_blank" rel="noopener noreferrer" aria-label="Stories (opens in a new tab)">Stories</a>
                <button type="button" onClick={onLatest} className={page?.hasNew ? "follow-primary" : undefined}>
                    {page?.hasNew ? "Show new posts" : "Refresh"}</button>
                <button type="button" aria-label="Close feed" onClick={onClose}><X size={18} aria-hidden="true" /></button>
            </div>
        </header>
        {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading feed…" : "Reconnect to view your feed.")}</p>}
        {result?.retry && <button type="button" onClick={retry}>Try again</button>}
        {page?.items.length === 0 && <div>
            <p>{before ? "No older posts available." : "Posts shared by people you follow will appear here."}</p>
            {!before && <button type="button" onClick={onFind}>Find people</button>}
        </div>}
        {page?.items.map(post => <article className="feed-card" key={post._id} aria-label={"Post by " + post.username}>
            <div className="feed-byline">
                <strong>{post.username}</strong>
                <small>Approved followers · <time dateTime={post.createdAt}>{dateFormat.format(new Date(post.createdAt))}</time></small>
            </div>
            <PostPhoto post={post} />
            {post.caption && <p className="feed-caption">{post.caption}</p>}
            {post.reaction && <PostLikeButton post={post} readAt={page.readAt} refresh={retry} />}
            {typeof post.saved === "boolean" && <PostSaveButton post={post} readAt={page.readAt} refresh={retry} />}
            <PostLinkActions id={post._id} />
            <PostComments post={post} />
            <PostReportButton post={post} />
        </article>)}
        <nav className="feed-pages" aria-label="Feed pages">
            {before && <button type="button" onClick={onNewer}>Newer posts</button>}
            {page?.next && <button type="button" onClick={() => onOlder(page.next)}>Older posts</button>}
        </nav>
    </>;
}

function FeedWindow({ onLatest, onClose, onFind, focusTop }) {
    const anchor = useRef(null);
    const [cursors, setCursors] = useState([]);
    const before = cursors.at(-1) || "";
    return <FeedPage key={before} anchor={anchor} before={before} onLatest={onLatest} onClose={onClose} onFind={onFind}
        onOlder={cursor => { setCursors(values => [...values, cursor]); focusTop(); }}
        onNewer={() => { setCursors(values => values.slice(0, -1)); focusTop(); }} />;
}

export default function FollowingFeed({ onClose, onFind }) {
    const dialog = useRef(null);
    const [visit, setVisit] = useState(0);
    function focusTop() {
        requestAnimationFrame(() => {
            const el = dialog.current;
            if (!el) return;
            el.scrollTop = 0;
            el.querySelector("h2")?.focus({ preventScroll: true });
        });
    }
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        el.querySelector("h2").focus();
        return () => el.close();
    }, []);
    return <dialog className="follow-center following-feed" ref={dialog} aria-labelledby="following-feed-title"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <FeedWindow key={visit} onClose={onClose} onFind={onFind} focusTop={focusTop}
            onLatest={() => { setVisit(n => n + 1); focusTop(); }} />
    </dialog>;
}

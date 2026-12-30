import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { usePrivateRead } from "./usePrivateRead";
import { postsApi } from "./postsApi";
import { useRef, useState } from "react";
import { Plus, RefreshCw, Search, UserSearch } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import StoryLink from "./StoryLink";
import StoryViewer from "./StoryViewer";
import PostCard from "./PostCard";
import MorePosts from "./MorePosts";
import { groupStories } from "./storyPlayback";
import { useStories, useStoryPreload } from "./useStories";
import { usePostPages } from "./usePostPages";
import { usePullToRefresh } from "../../hooks/usePullToRefresh";
import { refresh } from "../../cache/client";
import "../../styles/profile-posts.css";
import "../../styles/community-feed.css";

function StoryStrip({ onCamera }) {
    const [preview, setPreview] = useState(null);
    const { rows, deletionError, message, retry, refresh: reload } = useStories("?strip=1");
    const groups = groupStories(rows);
    useStoryPreload(groups.filter(g => !g.seen).map(g => g.start._id));
    const own = groups.find(group => group.start.mine);
    const ordered = own ? [own, ...groups.filter(group => group !== own)] : groups;
    const queue = ordered.flatMap(group => group.items);
    const add = <button type="button" className={own ? "story-add-small" : "story-link story-add"}
        aria-label="Add to your story" onClick={onCamera}>
        {own ? <Plus size={15} /> : <><i><Plus /></i>Your story</>}
    </button>;
    return <section className="story-strip" aria-label="Stories">
        {deletionError && <small role="alert">Couldn’t delete the story. Try again.</small>}
        {!own && add}
        {ordered.map(({ start, items, seen }) => <div className="story-person" key={start.author}>
            <StoryLink className={"story-link" + (seen ? " story-seen" : "")} item={start} rows={queue} onOpen={setPreview}>
                <i><Avatar name={start.username} src={start.profilePicture} size={47} /></i>
                <span dir="auto">{start.mine ? "Your story" : start.username}</span>
                <b aria-label={items.length + " stories"}>{items.length}</b>
            </StoryLink>
            {start.mine && add}
        </div>)}
        {!rows && <small role="status">{message}</small>}
        {retry && <button type="button" onClick={reload}>Retry stories</button>}
        {preview && <StoryViewer {...preview} onClose={() => { setPreview(null); reload(); }} />}
    </section>;
}

function LinkedItem({ id, onProfile }) {
    const navigate = useNavigate();
    const { state } = useLocation();
    const [result, refresh] = usePrivateRead(["post", id], async signal => {
        const readAt = performance.now();
        const res = await postsApi(id + "?view=detail&byline=1", { signal });
        return { readAt, post: await res.json() };
    });
    const { post, readAt } = result?.value || {};
    return <section className="linked-item" aria-label="Highlighted post">
        <header><button type="button" onClick={() => state?.fromChat || state?.fromActivity ? navigate(-1) :
            navigate("/chat?view=feed", { replace: true })}><span aria-hidden="true">← </span>{state?.fromChat ? "Back to chat" :
                state?.fromActivity ? "Back to activity" : "Back to feed"}</button>
            <span>{state?.fromChat ? "Shared post" : "Featured post"}</span></header>
        {post ? <PostCard post={post} readAt={readAt} refresh={refresh} owner={post.isOwner} onProfile={onProfile} /> :
            <p role="status">{result?.message || "Loading post…"} {result?.retry &&
                <button type="button" onClick={refresh}>Try again</button>}</p>}
    </section>;
}

export default function CommunityFeed({ viewer, onFind, onProfile, onCamera }) {
    const [mine, setMine] = useState(false);
    const [search, setSearch] = useState("");
    const list = useRef(null);
    const [params] = useSearchParams();
    const target = params.get("post")?.toLowerCase();
    const featured = /^[a-f0-9]{24}$/.test(target || "") ? target : null;
    const posts = usePostPages(mine ? "me" : null);
    function restart() {
        list.current?.scrollTo(0, 0);
        return Promise.all([posts.restart(), refresh("stories")]);
    }
    const pull = usePullToRefresh(list, restart, mine);
    const query = search.trim().toLocaleLowerCase();
    const visible = posts.entries.filter(({ post }) => post._id !== featured && [post.username, post.caption, post.alt]
        .some(value => (value || "").toLocaleLowerCase().includes(query)));
    function filter(value) {
        list.current.scrollTop = 0;
        setMine(value);
    }
    return <main className="community-feed" aria-label="Community feed" ref={list}>
        <div className="feed-shell">
            {featured && <LinkedItem key={featured} id={featured} onProfile={onProfile} />}
            <div className="feed-toolbar">
                <label><Search size={16} /><input type="search" aria-label="Search posts" placeholder="Search"
                    value={search} onChange={e => { list.current.scrollTop = 0; setSearch(e.target.value); }} /></label>
                <button type="button" aria-label="Find people" title="Find people" onClick={onFind}><UserSearch size={19} /></button>
                <div className="feed-filters">
                    <button type="button" aria-pressed={!mine} onClick={() => filter(false)}>All</button>
                    <button type="button" aria-pressed={mine} onClick={() => filter(true)}>My</button>
                </div>
                <button type="button" aria-label="Refresh feed" onClick={restart}><RefreshCw size={16} /></button>
            </div>
            {(pull.pending || pull.distance > 0) && <small role="status">{pull.pending ? "Refreshing…" :
                pull.ready ? "Release to refresh" : "Pull to refresh"}</small>}
            <StoryStrip onCamera={onCamera} />
            {posts.hasNew && <button type="button" className="new-feed-items" onClick={restart}>See new posts</button>}
            {!featured && !visible.length && !posts.busy && !posts.error && !posts.more && <div className="feed-empty">
                {query ? "No matching posts." : mine ? "Share your first post from Camera." : "No posts yet."}
            </div>}
            <div className="feed-grid">{visible.map(({ post, readAt }, index) =>
                <PostCard key={post._id} priority={index < 2} post={post} readAt={readAt} owner={mine || post.author === viewer}
                    refresh={posts.refresh} onProfile={onProfile} />)}
            </div>
            <MorePosts posts={posts} />
        </div>
    </main>;
}

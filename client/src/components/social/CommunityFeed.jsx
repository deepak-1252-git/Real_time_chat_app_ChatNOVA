import PostCard from "./PostCard";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Search, Shuffle, UserSearch, X } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import StoryComposer from "./StoryComposer";
import StoryLink from "./StoryLink";
import StoryViewer from "./StoryViewer";
import PostComposer from "./PostComposer";
import { communityFeed, profilePostPage } from "./postsApi";
import { cache } from "../../cache/client";
import { usePrivateRead } from "./usePrivateRead";
import { useStories } from "./useStories";
import "../../styles/profile-posts.css";
import "../../styles/community-feed.css";

function StoryStrip({ onShared }) {
    const [preview, setPreview] = useState(null);
    const [compose, setCompose] = useState(false);
    const { rows, message, retry, refresh } = useStories("");
    return (
        <section aria-labelledby="stories-heading">
            <div className="feed-section-title">
                <h2 id="stories-heading">Stories</h2>
                <Link to="/stories">24h updates →</Link>
            </div>
            <div className="story-strip">
                <button type="button" className="story-link" aria-haspopup="dialog" onClick={() => setCompose(true)}>
                    <i>
                        <Plus />
                    </i>
                    Your story
                </button>
                {compose && <StoryComposer onClose={() => setCompose(false)} onPublished={() => {
                    setCompose(false);
                    onShared();
                }} />}
                {rows?.map((item) => (
                    <StoryLink key={item._id} className="story-link" item={item} rows={rows} onOpen={setPreview}>
                        <i>
                            <Avatar name={item.username} size={45} />
                        </i>
                        {item.username}
                    </StoryLink>
                ))}
                {!rows && (
                    <small role="status">
                        {message} {retry && <button onClick={refresh}>Retry</button>}
                    </small>
                )}
            </div>
            {preview && <StoryViewer {...preview} onClose={() => setPreview(null)} />}
        </section>
    );
}

function FeedPage({ viewer, mine, search, onFind, onProfile, onRestart, heading }) {
    const [trail, setTrail] = useState([]);
    const { before, anchor } = trail.at(-1) || {};
    // Keep the first page on the same snapshot during socket invalidations
    // and back navigation. An explicit restart mounts a new FeedPage.
    const pinned = useRef(null);
    const read = useCallback(
        async (signal) => {
            if (mine) return profilePostPage("me", before, signal);
            const query = new URLSearchParams();
            const head = anchor || pinned.current;
            if (head) query.set("anchor", head);
            if (before) query.set("before", before);
            return communityFeed(query, signal);
        },
        [mine, before, anchor]
    );
    const [result, retry] = usePrivateRead(mine ? ["posts", "me", before || ""] : ["feed", anchor || "", before || ""], read);
    const page = result?.value;
    useEffect(() => {
        if (!mine && page?.anchor) pinned.current = page.anchor;
    }, [mine, page?.anchor]);

    function move(forward) {
        setTrail(current => forward ?
            [...current, { before: page.next, anchor: page.anchor }] : current.slice(0, -1));
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: "start" });
    }
    const query = search.trim().toLocaleLowerCase();
    const visible = page?.items.filter((post) =>
        [post.username || "", post.caption || "", post.alt || ""].some((value) =>
            value.toLocaleLowerCase().includes(query)
        )
    );
    return (
        <>
            {!page && (
                <p className="feed-empty" role="status">
                    {result?.message ||
                        (navigator.onLine ? "Loading posts…" : "Reconnect to view your feed.")}
                </p>
            )}
            {result?.retry && <div className="feed-retry">
                <button type="button" onClick={retry}>Try again</button>
                {!mine && <button type="button" onClick={onRestart}>Restart feed</button>}
            </div>}
            {!mine && page && <div className="feed-order">
                <span><Shuffle size={15} aria-hidden="true" /> Shuffled for this session</span>
                {page.hasNew && <button type="button" onClick={onRestart}>
                    <RefreshCw size={14} aria-hidden="true"/> New posts available
                </button>}
            </div>}
            {visible?.length === 0 && (
                <div className="feed-empty">
                    <p>
                        {query
                            ? "No matching posts on this page."
                            : mine
                              ? "Your photo posts will appear here."
                              : "New posts from the community will appear here."}
                    </p>
                    {!mine && !query && <button onClick={onFind}>Find people</button>}
                </div>
            )}
            <div className="feed-grid">
                {visible?.map(post => <PostCard key={post._id} post={post} readAt={page.readAt}
                    owner={mine || post.author === viewer} refresh={retry} onProfile={onProfile}/>)}
            </div>
            {(before || page?.next) && <nav className="feed-pages" aria-label="Feed pages">
                <button type="button" disabled={!before} onClick={() => move(false)}>
                    <ChevronLeft size={16} aria-hidden="true" /> {mine ? "Newer" : "Previous"}
                </button>
                <span role="status" aria-live="polite">Page {trail.length + 1}</span>
                <button type="button" disabled={!page?.next} onClick={() => move(true)}>
                    {mine ? "Older" : "Next"} <ChevronRight size={16} aria-hidden="true" />
                </button>
            </nav>}
        </>
    );
}

export default function CommunityFeed({ viewer, onFind, onProfile }) {
    const [mine, setMine] = useState(false);
    const [search, setSearch] = useState("");
    const [compose, setCompose] = useState(false);
    const [revision, setRevision] = useState(0);
    const [notice, setNotice] = useState("");
    const heading = useRef(null);
    function restart() {
        // Remounting alone can reuse a still-fresh cached first page.
        cache.removeQueries({ queryKey: mine ? ["posts", "me", ""] : ["feed", "", ""], exact: true });
        setRevision(value => value + 1);
    }
    return (
        <main className="community-feed">
            <div className="feed-shell">
                <div className="feed-toolbar">
                    <label>
                        <Search size={16} />
                        <input
                            type="search"
                            aria-label="Search this page of posts"
                            title="Search this page of posts"
                            placeholder="Search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </label>
                    <button className="feed-find" type="button" aria-label="Find people" title="Find people" onClick={onFind}>
                        <UserSearch size={18}/><span>Find people</span>
                    </button>
                    <button
                        className="new-post"
                        onClick={() => {
                            setCompose(true);
                            setNotice("");
                        }}
                    >
                        <Plus size={16} /> Add post
                    </button>
                </div>
                {compose && (
                    <section className="feed-compose">
                        <div className="feed-section-title">
                            <h2>New post</h2>
                        </div>
                        <PostComposer
                            onClose={() => setCompose(false)}
                            onPublished={() => {
                                setCompose(false);
                                setMine(true);
                                setSearch("");
                                setRevision((n) => n + 1);
                                setNotice("Post published.");
                            }}
                        />
                    </section>
                )}
                {notice && (
                    <p role="status">
                        {notice}{" "}
                        <button aria-label="Dismiss notice" onClick={() => setNotice("")}>
                            <X size={14} />
                        </button>
                    </p>
                )}
                <StoryStrip onShared={() => setNotice("Story shared.")} />
                <section aria-labelledby="community-title">
                    <div className="feed-section-title">
                        <h1 id="community-title" ref={heading} tabIndex={-1}>Community Feed</h1>
                        <div className="feed-filters">
                            <button aria-pressed={!mine} onClick={() => setMine(false)}>
                                All
                            </button>
                            <button aria-pressed={mine} onClick={() => setMine(true)}>
                                My posts
                            </button>
                            <button type="button" aria-label="Refresh feed" title="Refresh feed" onClick={restart}>
                                <RefreshCw size={14} />
                            </button>
                        </div>
                    </div>
                    <FeedPage viewer={viewer} onProfile={onProfile} key={mine + ":" + revision} mine={mine} search={search} onFind={onFind}
                        onRestart={restart} heading={heading} />
                </section>
            </div>
        </main>
    );
}

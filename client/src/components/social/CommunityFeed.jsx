import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, RefreshCw, Search, UserSearch, X } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import PostReportButton from "./PostReportButton";
import PostLinkActions from "./PostLinkActions";
import PostComments from "./PostComments";
import PostSaveButton from "./PostSaveButton";
import PostLikeButton from "./PostLikeButton";
import MakePublic from "./MakePublic";
import PostPhoto from "./PostPhoto";
import StoryComposer from "./StoryComposer";
import PostComposer from "./PostComposer";
import { communityFeed, profilePostPage } from "./postsApi";
import { refresh } from "../../cache/client";
import { usePrivateRead } from "./usePrivateRead";
import { useStories } from "./useStories";
import "../../styles/profile-posts.css";
import "../../styles/community-feed.css";

function StoryStrip({ onShared }) {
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
                    <Link
                        key={item._id}
                        className="story-link"
                        to={"/stories/" + item._id}
                        state={{ ids: rows.map((row) => row._id) }}
                    >
                        <i>
                            <Avatar name={item.username} size={45} />
                        </i>
                        {item.username}
                    </Link>
                ))}
                {!rows && (
                    <small role="status">
                        {message} {retry && <button onClick={refresh}>Retry</button>}
                    </small>
                )}
            </div>
        </section>
    );
}

function FeedPage({ viewer, mine, search, onFind, onProfile }) {
    const [trail, setTrail] = useState([]);
    const { before, anchor } = trail.at(-1) || {};
    const read = useCallback(
        async (signal) => {
            if (mine) return profilePostPage("me", before, signal);
            const query = new URLSearchParams();
            if (anchor) query.set("anchor", anchor);
            if (before) query.set("before", before);
            return communityFeed(query, signal);
        },
        [mine, before, anchor]
    );
    const [result, retry] = usePrivateRead(mine ? ["posts", "me", before || ""] : ["feed", anchor || "", before || ""], read);
    const page = result?.value;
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
            {result?.retry && <button onClick={retry}>Try again</button>}
            {page?.hasNew && (
                <button
                    onClick={() => {
                        setTrail([]);
                        refresh("feed", "", "");
                    }}
                >
                    Show new posts
                </button>
            )}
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
                {visible?.map((post) => (
                    <article className="feed-tile" key={post._id}>
                        <PostPhoto post={post} />
                        <div className="feed-details">
                            {post.caption && <p className="feed-caption">{post.caption}</p>}
                            <div className="feed-author">
                                <Avatar name={post.username || "You"} size={30} />
                                <div>
                                    {post.author !== viewer ? <button type="button" className="feed-profile"
                                        onClick={() => onProfile(post.author)} aria-label={"View profile of " + post.username}>
                                        {post.username}
                                    </button> : <strong>You</strong>}
                                    <small>
                                        {post.audience === "everyone" ? "Everyone signed in" : "Only me"} ·{" "}
                                        {new Date(post.createdAt).toLocaleDateString()}
                                    </small>
                                </div>
                            </div>
                            <MakePublic post={post} owner={mine} />
                            <div className="feed-reactions">
                                {post.reaction && (
                                    <PostLikeButton post={post} readAt={page.readAt} refresh={retry} />
                                )}
                                {typeof post.saved === "boolean" && (
                                    <PostSaveButton post={post} readAt={page.readAt} refresh={retry} />
                                )}
                            </div>
                            <PostComments post={post} />
                            <details>
                                <summary>Post options</summary>
                                <PostLinkActions id={post._id} />
                                {!mine && post.author !== viewer && <PostReportButton post={post} />}
                            </details>
                        </div>
                    </article>
                ))}
            </div>
            <nav className="feed-pages" aria-label="Feed pages">
                {before && (
                    <button onClick={() => setTrail((items) => items.slice(0, -1))}>Newer posts</button>
                )}
                {page?.next && (
                    <button onClick={() => setTrail((items) => [...items, { before: page.next, anchor: page.anchor }])}>Older posts</button>
                )}
            </nav>
        </>
    );
}

export default function CommunityFeed({ viewer, onFind, onProfile }) {
    const [mine, setMine] = useState(false);
    const [search, setSearch] = useState("");
    const [compose, setCompose] = useState(false);
    const [revision, setRevision] = useState(0);
    const [notice, setNotice] = useState("");
    return (
        <main className="community-feed">
            <div className="feed-shell">
                <div className="feed-toolbar">
                    <label>
                        <Search size={16} />
                        <input
                            type="search"
                            aria-label="Search this page of posts"
                            placeholder="Search posts on this page"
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
                        <h1 id="community-title">Community Feed</h1>
                        <div className="feed-filters">
                            <button aria-pressed={!mine} onClick={() => setMine(false)}>
                                All
                            </button>
                            <button aria-pressed={mine} onClick={() => setMine(true)}>
                                My posts
                            </button>
                            <button aria-label="Refresh feed" onClick={() => setRevision((n) => n + 1)}>
                                <RefreshCw size={14} />
                            </button>
                        </div>
                    </div>
                    <FeedPage viewer={viewer} onProfile={onProfile} key={mine + ":" + revision} mine={mine} search={search} onFind={onFind} />
                </section>
            </div>
        </main>
    );
}

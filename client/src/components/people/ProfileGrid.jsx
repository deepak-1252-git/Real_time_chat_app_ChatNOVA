import { useEffect, useRef, useState } from "react";
import Modal from "../media/Modal";
import PostCard from "../social/PostCard";
import { Bookmark, Camera, Grid3X3, Heart, LockKeyhole, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useMedia } from "../../cache/useMedia";
import MorePosts from "../social/MorePosts";
import { usePostPages } from "../social/usePostPages";
import { postsApi } from "../social/postsApi";
import SavedPosts from "../social/SavedPosts";

function Thumbnail({ post, onOpen, isOwner }) {
    const { url, error, open } = useMedia(["media", "post", post._id],
        signal => postsApi(post._id + "/photo", { signal }));
    if (error) return <button className="person-photo" type="button" onClick={open}>Retry photo</button>;
    return <button type="button" className="person-photo" onClick={onOpen} aria-haspopup="dialog"
        aria-label={"Open post · " + post.alt}>
        {url ? <img src={url} alt={post.alt} decoding="async"/> : <span className="person-placeholder"/>}
        {isOwner && post.audience !== "everyone" && <span className="person-private-badge" title="Only me">
            <LockKeyhole size={13} aria-hidden="true"/>
        </span>}
        {url && post.reaction && <span className="person-likes"><Heart size={15} aria-hidden="true"/>{post.reaction.count}</span>}
    </button>;
}

function ProfilePreview({ person, posts, selected, onSelect, onClose, isOwner }) {
    const start = useRef(null);
    const body = useRef(null);
    const index = posts.entries.findIndex(entry => entry.post._id === selected);
    const entry = posts.entries[index];
    const visible = !!entry;
    const atEnd = index === posts.entries.length - 1;
    useEffect(() => {
        if (!visible) { onClose(); return; }
        if (atEnd && posts.more && !posts.busy && !posts.error && !posts.offline) posts.next();
    }, [visible, atEnd, posts, onClose]);
    function step(distance) {
        const next = posts.entries[index + distance];
        if (next) {
            onSelect(next.post._id);
            body.current.scrollTop = 0;
        }
    }
    function touchStart(event) {
        start.current = event.touches.length === 1 && event.target.closest("dialog") === body.current.closest("dialog")
            ? event.touches[0] : null;
    }
    function touchEnd(event) {
        const from = start.current;
        start.current = null;
        if (!from || event.touches.length) return;
        const dx = event.changedTouches[0].clientX - from.clientX;
        const dy = event.changedTouches[0].clientY - from.clientY;
        if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) step(dx < 0 ? 1 : -1);
    }
    if (!entry) return null;
    return <Modal className="grid-preview" label="Post preview" onDismiss={onClose}>
        <div ref={body} className="grid-preview-body" onTouchStart={touchStart} onTouchEnd={touchEnd}
            onTouchCancel={() => { start.current = null; }}
            onKeyDown={event => {
                if (event.target.closest("dialog") !== body.current.closest("dialog")) return;
                if (event.key === "ArrowLeft") step(-1);
                if (event.key === "ArrowRight") step(1);
            }}>
            <header>
                <button type="button" aria-label="Close preview" onClick={onClose}><X size={21}/></button>
                <strong aria-live="polite">Post {index + 1}</strong>
                <button type="button" aria-label="Previous post" disabled={!index} onClick={() => step(-1)}><ChevronLeft/></button>
                <button type="button" aria-label="Next post" disabled={atEnd} onClick={() => step(1)}><ChevronRight/></button>
            </header>
            <PostCard key={selected} post={{ ...entry.post, username: person.username, profilePicture: person.profilePicture }}
                readAt={entry.readAt} owner={isOwner} onProfile={onClose} refresh={posts.refresh}/>
            {atEnd && posts.error && <button type="button" onClick={posts.next}>Retry loading posts</button>}
        </div>
    </Modal>;
}

export default function ProfileGrid({ person, owner, count, isOwner = false, viewerId = "" }) {
    const [selected, setSelected] = useState(null);
    const [tab, setTab] = useState("posts");
    const posts = usePostPages(owner, tab === "posts");
    return <section className="person-posts" aria-label={isOwner ? "Your posts" : "Public posts"}>
        <div className="person-posts-heading">
            {isOwner ? <div className="person-tabs" role="tablist" aria-label="Profile posts">
                <button type="button" role="tab" aria-selected={tab === "posts"}
                    className={tab === "posts" ? "is-active" : ""} onClick={() => setTab("posts")}>
                    <Grid3X3 size={16} aria-hidden="true"/> Posts <span>{count}</span>
                </button>
                <button type="button" role="tab" aria-selected={tab === "saved"}
                    className={tab === "saved" ? "is-active" : ""} onClick={() => setTab("saved")}>
                    <Bookmark size={16} aria-hidden="true"/> Saved
                </button>
            </div> : <h2><Grid3X3 size={17} aria-hidden="true"/> Posts <span>{count}</span></h2>}
        </div>
        {isOwner && tab === "saved" ? <SavedPosts viewer={viewerId}/> : <>
            {posts.empty && <div className="person-empty">
                <Camera size={28} aria-hidden="true"/>
                <strong>{isOwner ? "No posts yet" : "No public posts yet"}</strong>
            </div>}
            <div className="person-grid">{posts.entries.map(({ post }) => <Thumbnail key={post._id} post={post} onOpen={() => setSelected(post._id)} isOwner={isOwner}/>)}</div>
            <MorePosts posts={posts}/>
            {selected && <ProfilePreview person={person} posts={posts} selected={selected} isOwner={isOwner}
                onSelect={setSelected} onClose={() => setSelected(null)}/>}
        </>}
    </section>;
}

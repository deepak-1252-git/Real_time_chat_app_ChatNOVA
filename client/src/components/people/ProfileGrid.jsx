import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark, Camera, ChevronLeft, ChevronRight, Grid3X3, Heart, LockKeyhole, Plus, X } from "lucide-react";
import { useMedia } from "../../cache/useMedia";
import { postPath } from "../../auth/postLinks";
import { usePrivateRead } from "../social/usePrivateRead";
import { postsApi, profilePostPage } from "../social/postsApi";
import PostComposer from "../social/PostComposer";
import SavedPosts from "../social/SavedPosts";

function Thumbnail({ post, owner, isOwner }) {
    const { url, error, open } = useMedia(["media", "post", post._id],
        signal => postsApi(post._id + "/photo", { signal }));
    if (error) return <button className="person-photo" type="button" onClick={open}>Retry photo</button>;
    return <Link className="person-photo" to={postPath(post._id)} state={{ linkedProfile: owner }}
        aria-label={"Open post · " + post.alt}>
        {url ? <img src={url} alt={post.alt} decoding="async"/> : <span className="person-placeholder"/>}
        {isOwner && post.audience !== "everyone" && <span className="person-private-badge" title="Only me">
            <LockKeyhole size={13} aria-hidden="true"/>
        </span>}
        {url && post.reaction && <span className="person-likes"><Heart size={15} aria-hidden="true"/>{post.reaction.count}</span>}
    </Link>;
}

function ComposerDialog({ onPublished, onClose }) {
    const dialog = useRef(null);
    useEffect(() => {
        const node = dialog.current;
        node?.showModal();
        return () => node?.close();
    }, []);
    return <dialog ref={dialog} aria-labelledby="new-post-title" className="person-dialog person-compose-dialog"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <header>
            <h2 id="new-post-title">New photo post</h2>
            <button type="button" aria-label="Close composer" onClick={onClose}><X size={18}/></button>
        </header>
        <PostComposer onPublished={onPublished} onClose={onClose}/>
    </dialog>;
}

export default function ProfileGrid({ owner, count, isOwner = false, viewerId = "", onChanged }) {
    const [tab, setTab] = useState("posts");
    const [compose, setCompose] = useState(false);
    const [trail, setTrail] = useState([]);
    const before = trail.at(-1) || "";
    const [result, retry] = usePrivateRead(["posts", owner, before],
        signal => profilePostPage(owner, before, signal));
    const page = result?.value;

    function handlePublished() {
        setCompose(false);
        setTab("posts");
        setTrail([]);
        retry();
        onChanged?.();
    }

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
            <div className="person-posts-tools">
                {isOwner && <button type="button" className="person-new-post" onClick={() => setCompose(true)}>
                    <Plus size={16} aria-hidden="true"/> New post
                </button>}
                {tab === "posts" && (before || page?.next) && <nav aria-label="Profile post pages">
                    <button type="button" aria-label="Newer posts" disabled={!before} onClick={() => setTrail(trail.slice(0, -1))}>
                        <ChevronLeft size={18}/>
                    </button>
                    <button type="button" aria-label="Older posts" disabled={!page?.next} onClick={() => setTrail([...trail, page.next])}>
                        <ChevronRight size={18}/>
                    </button>
                </nav>}
            </div>
        </div>
        {compose && <ComposerDialog onPublished={handlePublished} onClose={() => setCompose(false)}/>}
        {isOwner && tab === "saved" ? <SavedPosts viewer={viewerId}/> : <>
            {!page && <p role="status">{result?.message || "Loading posts…"}</p>}
            {result?.retry && <button type="button" onClick={retry}>Retry posts</button>}
            {page?.items.length === 0 && <div className="person-empty">
                <Camera size={28} aria-hidden="true"/>
                <strong>{before ? "No older posts" : isOwner ? "No posts yet" : "No public posts yet"}</strong>
            </div>}
            <div className="person-grid">{page?.items.map(post => <Thumbnail key={post._id} post={post} owner={owner} isOwner={isOwner}/>)}</div>
        </>}
    </section>;
}

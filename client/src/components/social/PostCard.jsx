import { useState, useEffect, useRef } from "react";
import { Ellipsis, Globe2, LockKeyhole, MessageCircle, Send, Trash2, X } from "lucide-react";
import { profilePath } from "../../auth/postLinks";
import Avatar from "../globalcomp/Avatar";
import Modal from "../media/Modal";
import MakePublic from "./MakePublic";
import { cache } from "../../cache/client";
import { privateQuery } from "./usePrivateRead";
import PostComments from "./PostComments";
import PostLikeButton from "./PostLikeButton";
import PostLinkActions from "./PostLinkActions";
import PostPhoto from "./PostPhoto";
import PostReportButton from "./PostReportButton";
import PostSaveButton from "./PostSaveButton";
import { postsApi } from "./postsApi";
import "../../styles/profile-posts.css";
import "../../styles/post-card.css";

const stamp = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function preloadComments(id) {
    return cache.prefetchQuery(privateQuery(["comments", id, ""],
        async signal => (await postsApi(id + "/comments", { signal })).json()));
}

function PostOptions({ post, owner, onClose, remove }) {
    const [confirm, setConfirm] = useState(false);
    return <Modal className="post-sheet post-options" label="Post options" onDismiss={onClose}>
        <header><h2>{confirm ? "Delete post?" : "Post options"}</h2>
            <button type="button" aria-label="Close post options" onClick={onClose}><X size={20}/></button>
        </header>
        <div className="post-sheet-body">
            {confirm ? <>
                <p>The photo, likes and comments will be removed. This can’t be undone.</p>
                <div className="post-confirm">
                    <button type="button" autoFocus onClick={() => setConfirm(false)}>Cancel</button>
                    <button className="post-danger" type="button" onClick={remove}>
                        Confirm delete
                    </button>
                </div>

            </> : <>
                {owner ? <button type="button" className="post-danger" onClick={() => setConfirm(true)}>
                    <Trash2 size={18}/> Delete post
                </button> : <PostReportButton post={post}/>}
            </>}
        </div>
    </Modal>;
}

function PostAuthor({ post, name, owner, onProfile }) {
    const author = <><Avatar name={name} size={36} src={post.profilePicture}/><strong dir="auto">{name}</strong></>;
    if (owner) return <div className="post-person">{author}</div>;
    const label = "View profile of " + name;
    return onProfile ?
        <button type="button" aria-label={label} className="post-person" onClick={() => onProfile(post.author)}>{author}</button> :
        <a className="post-person" aria-label={label} href={profilePath(post.author)}>{author}</a>;
}

export default function PostCard({ post, owner, readAt, refresh, onProfile, onRemoved }) {
    const like = useRef(null);
    const card = useRef(null);
    const [hidden, setHidden] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        if (hidden || !card.current) return;
        if (!window.IntersectionObserver) { void preloadComments(post._id); return; }
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            observer.disconnect();
            void preloadComments(post._id);
        });
        observer.observe(card.current);
        return () => observer.disconnect();
    }, [post._id, hidden]);
    async function remove() {
        close();
        setHidden(true);
        try { await postsApi(post._id, { method: "DELETE", signal: AbortSignal.timeout(12000) }); }
        catch (err) {
            if (err.status === 404) { refresh(); return; }
            setHidden(false);
            setError("Couldn’t delete this post. Try again.");
        }
    }
    const [panel, setPanel] = useState("");
    const close = () => setPanel("");
    const name = post.username || (owner ? "You" : "Member");
    const isPublic = post.audience === "everyone";
    const audience = isPublic ? "Everyone signed in" : "Only me";
    const created = new Date(post.createdAt);
    const comments = () => setPanel("comments");
    if (hidden) return null;
    return <article ref={card} className="post-card feed-tile" aria-label={"Post by " + name}>
        <header className="post-head">
            <div className="post-identity">
                <PostAuthor post={post} owner={owner} name={name} onProfile={onProfile}/>
                <div className="post-meta">
                    <time dateTime={post.createdAt} title={created.toLocaleString()}>{stamp.format(created)}</time>
                    {isPublic ? <Globe2 size={12} aria-label={audience}/> : <><LockKeyhole size={12}/>{audience}</>}
                </div>
            </div>
            <button className="post-icon" type="button" aria-label="Post options" title="Post options"
                aria-haspopup="dialog" onClick={() => setPanel("options")}><Ellipsis size={22}/></button>
        </header>
        {error && <p role="alert">{error}</p>}
        <PostPhoto post={post} onLike={post.reaction ? () => like.current?.() : undefined}/>
        <div className="post-controls">
            {post.reaction && <PostLikeButton likeRef={like} post={post} readAt={readAt} refresh={refresh}/>}
            <button type="button" className="post-icon post-comment" title="Comment" aria-label="Comment"
                aria-haspopup="dialog" onClick={comments}><MessageCircle size={23}/></button>
            <button type="button" className="post-icon post-share" title={isPublic ? "Share post" : "Only public posts can be shared"}
                aria-label="Share post" aria-haspopup="dialog" disabled={!isPublic} onClick={() => setPanel("share")}>
                <Send size={22}/>
            </button>
            {typeof post.saved === "boolean" && <PostSaveButton post={post} readAt={readAt} refresh={refresh} onRemoved={onRemoved}/>}
        </div>
        <div className="post-footer">
            {post.caption && <p className="feed-caption" dir="auto">{post.caption}</p>}
            <button type="button" className="post-discussion" aria-haspopup="dialog" onClick={comments}>View comments</button>
            <MakePublic post={post} owner={owner}/>
        </div>
        {panel === "comments" && <PostComments post={post} onClose={close}/>}
        {panel === "share" && isPublic && <PostLinkActions id={post._id} onClose={close}/>}
        {panel === "options" && <PostOptions post={post} owner={owner} onClose={close} remove={remove}/>}
    </article>;
}

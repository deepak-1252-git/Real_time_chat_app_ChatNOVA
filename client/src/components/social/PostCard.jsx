import { useState, useRef } from "react";
import { EllipsisVertical, Globe2, LockKeyhole, MessageCircle, Share2, Trash2, X } from "lucide-react";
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
        async signal => (await postsApi(id + "/comments?sync=1", { signal })).json()));
}

function PostOptions({ post, owner, onClose, remove, anchor, onShare, readAt, refresh, onRemoved }) {
    const [confirm, setConfirm] = useState(false);
    const bounds = anchor.current?.getBoundingClientRect();
    const position = confirm || !bounds ? undefined : {
        position: "fixed", margin: 0, width: "186px", padding: 0, borderRadius: "18px",
        inset: "auto", top: Math.max(8, Math.min(bounds.bottom + 6, window.innerHeight - 184)),
        left: Math.max(8, Math.min(bounds.right - 186, window.innerWidth - 194))
    };
    return <Modal style={position} className={"post-sheet post-options" + (confirm ? "" : " quick-options")} label="Post options" onDismiss={onClose}>
        {confirm && <header><h2>Delete post?</h2>
            <button type="button" aria-label="Close post options" onClick={onClose}><X size={20}/></button>
        </header>}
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
                <button type="button" disabled={post.audience !== "everyone"} onClick={onShare}
                    title={post.audience === "everyone" ? "Share post" : "Only public posts can be shared"}>
                    <Share2 size={18}/> Share
                </button>
                {typeof post.saved === "boolean" && <PostSaveButton menu post={post} readAt={readAt}
                    refresh={refresh} onRemoved={onRemoved}/>}
                {owner ? <button type="button" className="post-danger" onClick={() => setConfirm(true)}>
                    <Trash2 size={18}/> Delete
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

export default function PostCard({ post, priority, owner, readAt, refresh, onProfile, onRemoved, detail = false }) {
    const like = useRef(null);
    const options = useRef(null);
    const [hidden, setHidden] = useState(false);
    const [error, setError] = useState("");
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
    if (hidden) return detail ? <p className="post-result" role="status">Post removed.</p> : null;
    return <article className="post-card feed-tile" aria-label={"Post by " + name}>
        <PostPhoto post={post} priority={priority} onLike={post.reaction ? () => like.current?.() : undefined}/>
        <button ref={options} className="post-icon options-toggle" type="button" aria-label="Post options"
            aria-haspopup="dialog" aria-expanded={panel === "options"} onClick={() => setPanel("options")}>
            <EllipsisVertical size={22}/>
        </button>
        {error && <p role="alert">{error}</p>}
        {post.caption && <p className="feed-caption" dir="auto">{post.caption}</p>}
        <footer className="post-head">
            <div className="post-identity">
                <PostAuthor post={post} owner={owner} name={name} onProfile={onProfile}/>
                <div className="post-meta">
                    <time dateTime={post.createdAt} title={created.toLocaleString()}>{stamp.format(created)}</time>
                    {isPublic ? <Globe2 size={12} aria-label={audience}/> : <LockKeyhole size={12} aria-label={audience}/>}
                </div>
            </div>
            <div className="post-controls">
                {post.reaction && <PostLikeButton compact likeRef={like} post={post} readAt={readAt} refresh={refresh}/>}
                <button type="button" className="post-icon post-comment" title="Comments" aria-label="Comment"
                    aria-haspopup="dialog" onPointerEnter={() => preloadComments(post._id)}
                    onFocus={() => preloadComments(post._id)} onClick={comments}>
                    <MessageCircle size={19}/>{post.commentCount ?? ""}
                </button>
            </div>
        </footer>
        <MakePublic post={post} owner={owner}/>
        {panel === "comments" && <PostComments post={post} onClose={close}/>}
        {panel === "share" && isPublic && <PostLinkActions id={post._id} onClose={close}/>}
        {panel === "options" && <PostOptions post={post} owner={owner} onClose={close} remove={remove}
            onShare={() => setPanel("share")} anchor={options} readAt={readAt} refresh={refresh} onRemoved={onRemoved}/>}
    </article>;
}

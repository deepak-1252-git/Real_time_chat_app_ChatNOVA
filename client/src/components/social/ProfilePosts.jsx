import { useCallback, useState } from "react";
import PostReportButton from "./PostReportButton";
import PostLinkActions from "./PostLinkActions";
import PostComments from "./PostComments";
import PostSaveButton from "./PostSaveButton";
import PostLikeButton from "./PostLikeButton";
import MakePublic from "./MakePublic";
import PostPhoto from "./PostPhoto";
import PostComposer from "./PostComposer";
import { postsApi, profilePostPage } from "./postsApi";
import { usePrivateRead } from "./usePrivateRead";
import "../../styles/profile-posts.css";

function PostsPage({ owner, before, onOlder, onNewer }) {
    const [confirm, setConfirm] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [notice, setNotice] = useState("");
    const read = useCallback(signal => profilePostPage(owner, before, signal), [owner, before]);
    const [result, refresh] = usePrivateRead(["posts", owner, before || ""], read);
    async function remove(id) {
        setDeleting(true); setNotice("");
        try { await postsApi(id, { method: "DELETE" }); setNotice("Post deleted."); }
        catch (err) { setNotice(err.message); }
        finally { setDeleting(false); setConfirm(null); refresh(); }
    }
    const page = result?.value;
    return <>
        {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading posts…" : "Reconnect to view posts.")}</p>}
        {result?.retry && <button type="button" onClick={refresh}>Retry posts</button>}
        {page?.items.length === 0 && <p>{before ? "No more posts." : "No posts to show."}</p>}
        {notice && <p role="status">{notice}</p>}
        <div className="post-grid">{page?.items.map(post => <article key={post._id}>
            <PostPhoto post={post} />
            <small>{post.audience === "everyone" ? "Everyone signed in" : "Only me"} · <time dateTime={post.createdAt}>
                {new Date(post.createdAt).toLocaleDateString()}</time></small>
            <MakePublic post={post} owner={owner === "me"} />
            {post.caption && <p>{post.caption}</p>}
            {post.reaction && <PostLikeButton post={post} readAt={page.readAt} refresh={refresh} />}
            {typeof post.saved === "boolean" && <PostSaveButton post={post} readAt={page.readAt} refresh={refresh} />}
            <PostLinkActions id={post._id} />
            <PostComments post={post} />
            {owner !== "me" && <PostReportButton post={post} />}
            {owner === "me" && (confirm === post._id ? <div className="post-actions">
                <button type="button" disabled={deleting} onClick={() => remove(post._id)}>Confirm delete</button>
                <button type="button" disabled={deleting} onClick={() => setConfirm(null)}>Cancel</button>
            </div> : <button type="button" onClick={() => setConfirm(post._id)}>Delete post</button>)}
        </article>)}</div>
        <div className="post-actions">{before && <button type="button" onClick={onNewer}>Newer posts</button>}
            {page?.next && <button type="button" onClick={() => onOlder(page.next)}>Older posts</button>}</div>
    </>;
}

export default function ProfilePosts({ owner }) {
    const [compose, setCompose] = useState(false);
    const [cursors, setCursors] = useState([]);
    const [revision, setRevision] = useState(0);
    const [notice, setNotice] = useState("");
    const before = cursors.at(-1) || "";
    function published() {
        setCompose(false); setCursors([]); setRevision(n => n + 1); setNotice("Post published.");
    }
    return <section className="profile-posts" aria-label="Photo posts">
        {owner === "me" && (compose ? <PostComposer onPublished={published} onClose={() => setCompose(false)} /> :
            <button type="button" onClick={() => { setNotice(""); setCompose(true); }}>Create photo post</button>)}
        {notice && <p role="status">{notice}</p>}
        <PostsPage key={owner + before + revision} owner={owner} before={before}
            onNewer={() => setCursors(values => values.slice(0, -1))} onOlder={cursor => setCursors(values => [...values, cursor])} />
    </section>;
}

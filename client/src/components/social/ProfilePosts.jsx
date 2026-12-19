import PostCard from "./PostCard";
import { useCallback, useState } from "react";
import PostComposer from "./PostComposer";
import { profilePostPage } from "./postsApi";
import { usePrivateRead } from "./usePrivateRead";
import "../../styles/profile-posts.css";

function PostsPage({ owner, before, onOlder, onNewer }) {
    const read = useCallback(signal => profilePostPage(owner, before, signal), [owner, before]);
    const [result, refresh] = usePrivateRead(["posts", owner, before || ""], read);
    const page = result?.value;
    return <>
        {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading posts…" : "Reconnect to view posts.")}</p>}
        {result?.retry && <button type="button" onClick={refresh}>Retry posts</button>}
        {page?.items.length === 0 && <p>{before ? "No more posts." : "No posts to show."}</p>}
        <div className="post-grid">{page?.items.map(post =>
            <PostCard key={post._id} post={post} owner={owner === "me"} readAt={page.readAt} refresh={refresh}/>
        )}</div>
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
        {owner === "me" && <>
            <button type="button" aria-haspopup="dialog" onClick={() => { setNotice(""); setCompose(true); }}>Create photo post</button>
            {compose && <PostComposer onPublished={published} onClose={() => setCompose(false)} />}
        </>}
        {notice && <p role="status">{notice}</p>}
        <PostsPage key={owner + before + revision} owner={owner} before={before}
            onNewer={() => setCursors(values => values.slice(0, -1))} onOlder={cursor => setCursors(values => [...values, cursor])} />
    </section>;
}

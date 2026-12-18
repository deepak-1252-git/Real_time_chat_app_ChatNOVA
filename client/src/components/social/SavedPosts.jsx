import { useCallback, useRef, useState } from "react";
import { savedPostPage } from "./postsApi";
import { usePrivateRead } from "./usePrivateRead";
import PostReportButton from "./PostReportButton";
import PostLinkActions from "./PostLinkActions";
import PostComments from "./PostComments";
import MakePublic from "./MakePublic";
import PostPhoto from "./PostPhoto";
import PostSaveButton from "./PostSaveButton";
import "../../styles/profile-posts.css";

function SavedPage({ viewer, before, older, newer, announce }) {
    const read = useCallback(signal => savedPostPage(before, signal), [before]);
    const [result, refresh] = usePrivateRead(["saved", before || ""], read);
    const page = result?.value;
    function removed() {
        announce("Post removed from saved posts.");
        refresh();
    }
    return <>
        {!page && <p role="status">{result?.message || (navigator.onLine ? "Loading saved posts…" : "Reconnect to view saved posts.")}</p>}
        {result?.retry && <button type="button" onClick={refresh}>Retry saved posts</button>}
        {page?.items.length === 0 && <p>{before ? "No older saved posts." : "No saved posts to show."}</p>}
        <div className="post-grid">{page?.items.map(post => <article key={post._id} aria-label={"Post by " + post.username}>
            <strong>{post.username}</strong>
            <PostPhoto post={post} />
            <small>{post.audience === "everyone" ? "Everyone signed in" : "Only me"} · <time dateTime={post.createdAt}>
                {new Date(post.createdAt).toLocaleDateString()}</time></small>
            <MakePublic post={post} owner={viewer === post.author} />
            {post.caption && <p>{post.caption}</p>}
            <PostSaveButton post={post} readAt={page.readAt} refresh={refresh} onRemoved={removed} />
            <PostLinkActions id={post._id} />
            <PostComments post={post} />
            {viewer && viewer !== post.author && <PostReportButton post={post} />}
        </article>)}</div>
        <nav className="post-actions" aria-label="Saved posts pages">
            {before && <button type="button" onClick={newer}>Newer saves</button>}
            {page?.next && <button type="button" onClick={() => older(page.next)}>Older saves</button>}
        </nav>
    </>;
}

export default function SavedPosts({ viewer }) {
    const [history, setHistory] = useState([]);
    const [notice, setNotice] = useState("");
    const title = useRef(null);
    const before = history.at(-1) || "";
    function announce(message) {
        setNotice(message);
        title.current?.focus();
    }
    return <section className="profile-posts" aria-label="Saved posts">
        <h3 ref={title} tabIndex={-1}>Saved posts</h3>
        <p>Only you can see this list.</p>
        <p role="status">{notice}</p>
        <SavedPage viewer={viewer} key={before} before={before} announce={announce}
            older={cursor => { setHistory(values => [...values, cursor]); announce(""); }}
            newer={() => { setHistory(values => values.slice(0, -1)); announce(""); }} />
    </section>;
}

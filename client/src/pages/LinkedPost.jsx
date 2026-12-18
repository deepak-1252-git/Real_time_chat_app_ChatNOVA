import { useCallback, useEffect } from "react";
import { Link, useParams, useLocation, useNavigate } from "react-router-dom";
import { postPath, profilePath } from "../auth/postLinks";
import PostComments from "../components/social/PostComments";
import PostLikeButton from "../components/social/PostLikeButton";
import PostLinkActions from "../components/social/PostLinkActions";
import MakePublic from "../components/social/MakePublic";
import PostPhoto from "../components/social/PostPhoto";
import PostReportButton from "../components/social/PostReportButton";
import PostSaveButton from "../components/social/PostSaveButton";
import { postsApi } from "../components/social/postsApi";
import { usePrivateRead } from "../components/social/usePrivateRead";
import "../styles/profile-posts.css";
import "../styles/linked-post.css";

function PostContent({ id }) {
    const read = useCallback(async signal => {
        const readAt = performance.now();
        const response = await postsApi(id + "?view=detail", { signal });
        return { post: await response.json(), readAt };
    }, [id]);
    const [result, refresh] = usePrivateRead(["post", id], read);
    const { post, readAt } = result?.value || {};
    if (!post) return <>
        <p role="status">{result?.message || (navigator.onLine ? "Loading post…" : "Reconnect to view this post.")}</p>
        {result?.retry && <button type="button" onClick={refresh}>Retry post</button>}
    </>;
    return <article aria-label={"Post by " + post.username}>
        <strong>{post.username}</strong>
        <p className="linked-post-byline">{post.audience === "everyone" ? "Everyone signed in" : "Only me"} · <time dateTime={post.createdAt}>
            {new Date(post.createdAt).toLocaleString()}</time></p>
        <PostPhoto post={post} />
        {post.caption && <p className="linked-post-caption">{post.caption}</p>}
        <MakePublic post={post} owner={post.isOwner} />
        <PostLikeButton post={post} readAt={readAt} refresh={refresh} />
        <PostSaveButton post={post} readAt={readAt} refresh={refresh} />
        <div className="linked-post-actions"><PostComments post={post} />
            {!post.isOwner && <PostReportButton post={post} />}</div>
        <PostLinkActions id={id} currentPage />
    </article>;
}

export default function LinkedPost() {
    const { id } = useParams();
    const navigate = useNavigate();
    const profile = profilePath(useLocation().state?.linkedProfile);
    useEffect(() => {
        document.body.setAttribute("data-chatnova-theme", localStorage.getItem("chatnova_theme") || "light");
        const title = document.title;
        document.title = "Photo post · ChatNOVA";
        return () => { document.title = title; };
    }, []);
    return <main className="linked-post-page"><div className="linked-post-shell">
        {profile ? <Link to={profile} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            navigate(-1);
        }}>Back to profile</Link> : <Link to="/chat">Go to inbox</Link>}
        <section className="linked-post-card" aria-labelledby="linked-post-heading">
            <h1 id="linked-post-heading">Photo post</h1>
            {postPath(id) ? <PostContent key={id} id={id} /> : <p role="status">Post unavailable.</p>}
        </section>
    </div></main>;
}

import { useCallback, useEffect } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ImageOff } from "lucide-react";
import PostCard from "../components/social/PostCard";
import { postPath, profilePath } from "../auth/postLinks";
import { postsApi } from "../components/social/postsApi";
import { usePrivateRead } from "../components/social/usePrivateRead";
import "../styles/linked-post.css";

function PostContent({ id, onProfile }) {
    const read = useCallback(async signal => {
        const readAt = performance.now();
        const response = await postsApi(id + "?view=detail&byline=1", { signal });
        return { post: await response.json(), readAt };
    }, [id]);
    const [result, refresh] = usePrivateRead(["post", id], read);
    const { post, readAt } = result?.value || {};
    if (!post) return <div className="post-result" role="status">
        {result && <ImageOff size={28} aria-hidden="true"/>}
        <p>{result?.message || (navigator.onLine ? "Loading post…" : "Reconnect to view this post.")}</p>
        {result?.retry && <button type="button" onClick={refresh}>Retry post</button>}
    </div>;
    return <PostCard post={post} priority detail owner={post.isOwner} readAt={readAt}
        refresh={refresh} onProfile={onProfile}/>;
}

export function PostDetail({ id, onProfile, inApp = false }) {
    const navigate = useNavigate();
    const { state } = useLocation();
    const profile = profilePath(state?.linkedProfile);
    const source = state?.fromChat ? "chat" : state?.fromActivity ? "activity" : profile ? "profile" : null;
    const title = state?.fromChat ? "Shared post" : "Post";
    function back() {
        if (source && window.history.state?.idx > 0) return navigate(-1);
        const fallback = source === "activity" ? "/chat?view=activity" :
            profile || (inApp && source !== "chat" ? "/chat?view=feed" : "/chat");
        navigate(fallback, { replace: true });
    }
    useEffect(() => {
        const previous = document.title;
        document.title = title + " · ChatNOVA";
        return () => { document.title = previous; };
    }, [title]);
    return <main className={"post-detail" + (inApp ? "" : " linked-post-page")} aria-label={title}>
        <header className="post-detail-bar">
            <button type="button" onClick={back} aria-label={"Back to " + (source || (inApp ? "feed" : "inbox"))}>
                <ArrowLeft size={22}/>
            </button>
            <h1>{title}</h1>
        </header>
        <div className="post-detail-body">
            {postPath(id) ? <PostContent key={id} id={id} onProfile={onProfile}/> :
                <p className="post-result" role="status">Post unavailable.</p>}
        </div>
    </main>;
}

export default function LinkedPost() {
    const { id } = useParams();
    return <PostDetail key={id} id={id}/>;
}

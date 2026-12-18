import { useState } from "react";
import { Link } from "react-router-dom";
import { Camera, ChevronLeft, ChevronRight, Grid3X3, Heart } from "lucide-react";
import { useMedia } from "../../cache/useMedia";
import { postPath } from "../../auth/postLinks";
import { usePrivateRead } from "../social/usePrivateRead";
import { postsApi, profilePostPage } from "../social/postsApi";

function Thumbnail({ post, owner }) {
    const { url, error, open } = useMedia(["media", "post", post._id],
        signal => postsApi(post._id + "/photo", { signal }));
    if (error) return <button className="person-photo" type="button" onClick={open}>Retry photo</button>;
    return <Link className="person-photo" to={postPath(post._id)} state={{ linkedProfile: owner }}
        aria-label={"Open post · " + post.alt}>
        {url ? <img src={url} alt={post.alt} decoding="async"/> : <span className="person-placeholder"/>}
        {url && post.reaction && <span className="person-likes"><Heart size={15} aria-hidden="true"/>{post.reaction.count}</span>}
    </Link>;
}

export default function ProfileGrid({ owner, count }) {
    const [trail, setTrail] = useState([]);
    const before = trail.at(-1) || "";
    const [result, retry] = usePrivateRead(["posts", owner, before],
        signal => profilePostPage(owner, before, signal));
    const page = result?.value;
    return <section className="person-posts" aria-label="Public posts">
        <div className="person-posts-heading">
            <h2><Grid3X3 size={17} aria-hidden="true"/> Posts <span>{count}</span></h2>
            {(before || page?.next) && <nav aria-label="Profile post pages">
                <button type="button" aria-label="Newer posts" disabled={!before} onClick={() => setTrail(trail.slice(0, -1))}>
                    <ChevronLeft size={18}/>
                </button>
                <button type="button" aria-label="Older posts" disabled={!page?.next} onClick={() => setTrail([...trail, page.next])}>
                    <ChevronRight size={18}/>
                </button>
            </nav>}
        </div>
        {!page && <p role="status">{result?.message || "Loading posts…"}</p>}
        {result?.retry && <button type="button" onClick={retry}>Retry posts</button>}
        {page?.items.length === 0 && <div className="person-empty">
            <Camera size={28} aria-hidden="true"/>
            <strong>{before ? "No older posts" : "No public posts yet"}</strong>
        </div>}
        <div className="person-grid">{page?.items.map(post => <Thumbnail key={post._id} post={post} owner={owner}/>)}</div>
    </section>;
}

import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import StoryViewer from "../components/social/StoryViewer";
import StoryLink from "../components/social/StoryLink";
import { useStories } from "../components/social/useStories";
import "../styles/linked-post.css";
import "../styles/profile-posts.css";
import "../styles/stories.css";

const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);

function Gallery({ before, onOpen }) {
    const { rows, deletionError, next, retry, refresh, message } = useStories(before ? "?" + new URLSearchParams({ before }) : "");
    return <>
        {deletionError && <p role="alert">Couldn’t delete the story. Try again.</p>}
        {!rows && <p role="status">{message}</p>}
        {retry && <button type="button" onClick={refresh}>Retry stories</button>}
        {rows?.length === 0 && <p>{before ? "No older stories." : "No active stories."}</p>}
        <ul className="story-list">{rows?.map(item => <li key={item._id}>
            <StoryLink item={item} rows={rows} onOpen={onOpen}>
                <strong>{item.mine ? "Your story" : item.username}</strong>
                <span>{item.caption || item.alt}</span>
            </StoryLink>
        </li>)}</ul>
        <nav className="story-nav" aria-label="Story pages">
            {before && <Link to="/stories">Latest stories</Link>}
            {next && <Link to={"/stories?" + new URLSearchParams({ before: next })}>Older stories</Link>}
        </nav>
    </>;
}

export default function Stories() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [preview, setPreview] = useState(null);
    const [query] = useSearchParams();
    const before = query.get("before") || "";
    useEffect(() => {
        const original = document.title; document.title = "Stories · ChatNOVA";
        return () => { document.title = original; };
    }, []);
    const linked = validId(id) ? id.toLowerCase() : null;
    const active = linked ? { start: linked, ids: [linked] } : preview;
    function closeViewer() {
        setPreview(null);
        if (linked) navigate("/stories", { replace: true });
    }
    if (!id && query.get("compose") === "1") return <Navigate replace to="/chat?view=feed&camera=story"/>;
    return <main className="linked-post-page"><div className="linked-post-shell">
        <Link to="/chat?view=feed">Back to feed</Link>
        <section className="linked-post-card stories" aria-label="Stories">
            <h1>Stories</h1>
            {id && !linked && <p role="status">Story unavailable.</p>}
            <p>Stories are visible for 24 hours.</p>
            <Link to="/chat?view=feed&camera=story">Create story</Link>
            <Gallery key={before} before={before} onOpen={setPreview} />
            {active && <StoryViewer key={active.start} {...active} onClose={closeViewer} />}
        </section>
    </div></main>;
}

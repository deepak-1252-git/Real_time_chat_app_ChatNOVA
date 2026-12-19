import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import StoryComposer from "../components/social/StoryComposer";
import StoryViewer from "../components/social/StoryViewer";
import StoryLink from "../components/social/StoryLink";
import { useStories } from "../components/social/useStories";
import "../styles/linked-post.css";
import "../styles/profile-posts.css";
import "../styles/stories.css";

const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);

function Gallery({ before, onOpen }) {
    const { rows, next, retry, refresh, message } = useStories(before ? "?" + new URLSearchParams({ before }) : "");
    return <>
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
    const [query, setQuery] = useSearchParams();
    const [compose, setCompose] = useState(false);
    const fromLink = query.get("compose") === "1";
    function closeComposer() {
        setCompose(false);
        if (fromLink) {
            const clean = new URLSearchParams(query);
            clean.delete("compose");
            setQuery(clean, { replace: true });
        }
    }
    const before = query.get("before") || "";
    useEffect(() => {
        document.body.setAttribute("data-chatnova-theme", localStorage.getItem("chatnova_theme") || "light");
        const original = document.title; document.title = "Stories · ChatNOVA";
        return () => { document.title = original; };
    }, []);
    const linked = validId(id) ? id.toLowerCase() : null;
    const active = linked ? { start: linked, ids: [linked] } : preview;
    function closeViewer() {
        setPreview(null);
        if (linked) navigate("/stories", { replace: true });
    }
    return <main className="linked-post-page"><div className="linked-post-shell">
        <Link to="/chat?view=feed">Back to feed</Link>
        <section className="linked-post-card stories" aria-label="Stories">
            <h1>Stories</h1>
            {id && !linked && <p role="status">Story unavailable.</p>}
            <p>Stories are visible for 24 hours.</p>
            <button type="button" aria-haspopup="dialog" onClick={() => setCompose(true)}>Create story</button>
            {!id && (compose || fromLink) && <StoryComposer onClose={closeComposer} onPublished={newId => {
                closeComposer();
                setPreview({ start: newId, ids: [newId] });
            }} />}
            <Gallery key={before} before={before} onOpen={setPreview} />
            {active && <StoryViewer key={active.start} {...active} onClose={closeViewer} />}
        </section>
    </div></main>;
}

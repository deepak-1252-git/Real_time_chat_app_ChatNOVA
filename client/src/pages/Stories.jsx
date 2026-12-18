import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import StoryComposer from "../components/social/StoryComposer";
import PostPhoto from "../components/social/PostPhoto";
import ReportDialog from "../components/safety/MessageReportDialog";
import { storiesApi } from "../components/social/postsApi";
import { useStories } from "../components/social/useStories";
import "../styles/linked-post.css";
import "../styles/profile-posts.css";
import "../styles/stories.css";

const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);

function Gallery({ before }) {
    const { rows, next, retry, refresh, message } = useStories(before ? "?" + new URLSearchParams({ before }) : "");
    return <>
        {!rows && <p role="status">{message}</p>}
        {retry && <button type="button" onClick={refresh}>Retry stories</button>}
        {rows?.length === 0 && <p>{before ? "No older stories." : "No active stories."}</p>}
        <ul className="story-list">{rows?.map(item => <li key={item._id}>
            <Link to={"/stories/" + item._id} state={{ ids: rows.map(row => row._id), before }}>
                <strong>{item.mine ? "Your story" : item.username}</strong>
                <span>{item.caption || item.alt}</span>
            </Link>
        </li>)}</ul>
        <nav className="story-nav" aria-label="Story pages">
            {before && <Link to="/stories">Latest stories</Link>}
            {next && <Link to={"/stories?" + new URLSearchParams({ before: next })}>Older stories</Link>}
        </nav>
    </>;
}

function Viewer({ id, ids, playing, setPlaying, navigate, before }) {
    const { rows, retry, refresh, message } = useStories(id);
    const item = rows?.[0];
    const shownId = item?._id;
    const [report, setReport] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const index = ids.indexOf(id);
    const prev = index > 0 && ids[index - 1], next = index >= 0 && ids[index + 1];
    const go = useCallback(to => navigate("/stories/" + to, { replace: true, state: { ids, before } }), [navigate, ids, before]);
    useEffect(() => {
        if (!playing || !shownId || !next || report || confirm) return;
        const timer = setTimeout(() => { if (!document.hidden) go(next); }, 8000);
        return () => clearTimeout(timer);
    }, [playing, shownId, next, go, report, confirm]);
    useEffect(() => {
        if (rows && (!item || !next)) setPlaying(false);
    }, [rows, item, next, setPlaying]);
    async function remove() {
        setBusy(true); setError("");
        try {
            await storiesApi(id, { method: "DELETE" });
            navigate("/stories", { replace: true });
        } catch (err) { setError(err.message); setConfirm(false); refresh(); }
        finally { setBusy(false); }
    }
    async function submitReport(body, signal) {
        return (await storiesApi(id + "/reports", { method: "POST", signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    }
    function pauseForInteraction(event) {
        if (!event.target.closest("[data-playback]")) setPlaying(false);
    }
    return <div onFocusCapture={pauseForInteraction} onPointerDownCapture={pauseForInteraction}>
        {!item && <p role="status">{rows ? "Story unavailable." : message}</p>}
        {retry && <button type="button" onClick={refresh}>Retry story</button>}
        {error && <p role="alert">{error}</p>}
        {item && <article aria-label={"Story by " + item.username}>
            <strong>{item.username}</strong>
            <p>{item.audience === "connections" ? "Connections" : "Only me"} · Expires <time dateTime={item.expiresAt}>{new Date(item.expiresAt).toLocaleString()}</time></p>
            <PostPhoto key={id} post={item} story overlay />
            {item.mine ? (confirm ? <div className="story-nav">
                <button type="button" disabled={busy} onClick={remove}>Confirm delete</button>
                <button type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
            </div> : <button type="button" onClick={() => { setPlaying(false); setConfirm(true); }}>Delete story</button>) :
                <button type="button" onClick={() => { setPlaying(false); setReport(true); }}>Report story</button>}
            {report && <ReportDialog source="story" onReport={submitReport} onClose={() => setReport(false)}>
                <figure className="report-post-preview"><PostPhoto post={item} story /><figcaption>{item.alt}</figcaption></figure>
                {item.caption && <blockquote>{item.caption}</blockquote>}
            </ReportDialog>}
        </article>}
        <nav className="story-nav" aria-label="Story navigation">
            {prev && <button type="button" onClick={() => { setPlaying(false); go(prev); }}>Previous story</button>}
            {next && <button type="button" onClick={() => { setPlaying(false); go(next); }}>Next story</button>}
            {item && next && <button type="button" data-playback onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play stories"}</button>}
            <Link to={before ? "/stories?" + new URLSearchParams({ before }) : "/stories"}>Close story</Link>
        </nav>
    </div>;
}

const empty = [];
export default function Stories() {
    const { id } = useParams();
    const location = useLocation(), navigate = useNavigate();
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
    const [playing, setPlaying] = useState(false);
    const before = query.get("before") || "";
    useEffect(() => {
        document.body.setAttribute("data-chatnova-theme", localStorage.getItem("chatnova_theme") || "light");
        const original = document.title; document.title = "Stories · ChatNOVA";
        const pause = () => setPlaying(false);
        document.addEventListener("visibilitychange", pause);
        window.addEventListener("blur", pause);
        return () => {
            document.title = original;
            document.removeEventListener("visibilitychange", pause);
            window.removeEventListener("blur", pause);
        };
    }, []);
    useEffect(() => { if (!id) setPlaying(false); }, [id]);
    return <main className="linked-post-page"><div className="linked-post-shell">
        <Link to="/chat?view=feed">Back to feed</Link>
        <section className="linked-post-card stories" aria-label="Stories">
            <h1>{id ? "Story" : "Stories"}</h1>
            {!id ? <>
                <p>Stories are visible for 24 hours.</p>
                <button type="button" aria-haspopup="dialog" onClick={() => setCompose(true)}>Create story</button>
                {(compose || fromLink) && <StoryComposer onClose={closeComposer} onPublished={newId => {
                    setCompose(false);
                    navigate("/stories/" + newId, { replace: fromLink });
                }} />}
                <Gallery key={before} before={before} />
            </> : validId(id) ? <Viewer key={id} id={id} ids={location.state?.ids || empty} before={location.state?.before || ""}
                navigate={navigate} playing={playing} setPlaying={setPlaying} /> :
                <><p role="status">Story unavailable.</p><Link to="/stories">All stories</Link></>}
        </section>
    </div></main>;
}

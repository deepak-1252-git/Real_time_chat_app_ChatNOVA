import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Flag, ImageOff, LockKeyhole, Pause, Play, Trash2, UsersRound, X } from "lucide-react";
import StoryAudience from "./StoryAudience";
import Avatar from "../globalcomp/Avatar";
import Modal from "../media/Modal";
import TextOverlay from "../media/TextOverlay";
import ReportDialog from "../safety/MessageReportDialog";
import PostPhoto from "./PostPhoto";
import { storiesApi } from "./postsApi";
import { useStories } from "./useStories";
import { useMedia } from "../../cache/useMedia";
import { useStoryPlayback } from "./useStoryPlayback";
import { storyAge, storyDuration } from "./storyPlayback";
import "../../styles/story-viewer.css";

function DeleteStory({ id, onCancel, onDeleted }) {
    const request = useRef(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => () => request.current?.abort(), []);

    async function remove() {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true);
        setError("");
        const timeout = setTimeout(() => controller.abort(), 20_000);
        try {
            await storiesApi(id, { method: "DELETE", signal: controller.signal });
            onDeleted();
        } catch (err) {
            if (err.status === 404) onDeleted();
            else setError(controller.signal.aborted ? "Confirmation timed out. Check your stories before retrying." : err.message);
        } finally {
            clearTimeout(timeout);
            request.current = null;
            setBusy(false);
        }
    }
    return <Modal className="story-delete" label="Delete story?" onDismiss={() => { if (!busy) onCancel(); }}>
        <div>
            <h2>Delete story?</h2>
            <p>This story will disappear for you and your connections. You can’t undo this.</p>
            {error && <p role="alert">{error}</p>}
            <footer>
                <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
                <button type="button" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Confirm delete"}</button>
            </footer>
        </div>
    </Modal>;
}

function StorySlide({ id, index, count, onNext, onPrevious, onClose, paused, onToggle }) {
    const { rows, unavailable, retry, refresh, message } = useStories(id);
    const item = rows?.[0];
    const { url, error, open, busy } = useMedia(["media", "story", item?._id ?? null],
        signal => storiesApi(id + "/photo", { signal }), Boolean(item));
    const [decoded, setDecoded] = useState("");
    const [broken, setBroken] = useState(false);
    const [panel, setPanel] = useState(null);
    const frame = useRef(null);
    const ready = Boolean(item && url && decoded === url && !broken);
    const { progress, gestures, holding } = useStoryPlayback(ready && !panel && !paused, onNext, onPrevious, onToggle);
    const missing = unavailable || rows?.length === 0;
    const hasNext = index + 1 < count;
    useEffect(() => { frame.current.focus({ preventScroll: true }); }, []);

    function keyboard(event) {
        if (panel || event.altKey || event.metaKey || event.ctrlKey || event.repeat) return;
        if (event.key === "ArrowRight") onNext();
        else if (event.key === "ArrowLeft") onPrevious();
        else if (event.key === " " && event.target === frame.current && ready) onToggle();
        else return;
        event.preventDefault();
    }
    async function report(body, signal) {
        const response = await storiesApi(id + "/reports", { method: "POST", signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return response.json();
    }

    return <>
        <div className="story-screen" ref={frame} tabIndex={-1} onKeyDown={keyboard}
            role="group" aria-label={"Story " + (index + 1) + " of " + count}>
            <div className="story-picture" {...(ready ? gestures : {})}>
                {item && url && !broken && <img draggable={false} alt={item.captionEmbedded ? item.caption : item.alt} src={url}
                    onLoad={() => setDecoded(url)} onError={() => setBroken(true)} />}
                {ready && !item.captionEmbedded && <TextOverlay text={item.caption} />}
            </div>
            {!ready && <div className="story-load" role="status">
                {missing || error || broken ? <ImageOff size={28}/> : null}
                {missing ? "Story unavailable." : !item ? message : broken ? "Photo unavailable." : error || "Loading photo…"}
                {!item && !missing && retry && <button type="button" onClick={refresh}>Retry story</button>}
                {item && (error || broken) && <button type="button" disabled={busy}
                    onClick={() => { setBroken(false); open(); }}>Retry photo</button>}
            </div>}
            <header className="story-top">
                <div className="story-progress">
                    {Array.from({ length: count }, (_, i) => i === index ?
                        <progress key={i} ref={progress} aria-label="Story progress" max={storyDuration} value={0} /> :
                        <span key={i} data-complete={i < index} />)}
                </div>
                <div className="story-toolbar">
                    <div className="story-byline" aria-live="polite">
                        {item && <>
                            <Avatar name={item.username} src={item.profilePicture} size={38} />
                            <div>
                                <strong>{item.mine ? "Your story" : item.username}</strong>
                                <time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>
                                    {storyAge(item.createdAt)}
                                </time>
                            </div>
                        </>}
                    </div>
                    <button type="button" aria-label={paused ? "Play story" : "Pause story"}
                        disabled={!ready} onClick={onToggle}>
                        {paused ? <Play fill="currentColor"/> : <Pause fill="currentColor"/>}
                    </button>
                    <button type="button" aria-label="Close story" onClick={onClose}><X /></button>
                </div>
            </header>
            {holding && <span className="story-held" role="status"><Pause size={13} fill="currentColor"/> Paused</span>}
            {ready && <StoryAudience item={item} open={panel === "viewers"}
                onOpen={() => setPanel("viewers")} onClose={() => setPanel(null)}/>}
            <footer className="story-bottom">
                {item && <span title={"Expires " + new Date(item.expiresAt).toLocaleString()}>
                    {item.audience === "connections" ? <><UsersRound /> Connections</> : <><LockKeyhole /> Only me</>}
                </span>}
                {item && (item.mine ?
                    <button type="button" aria-label="Delete story" onClick={() => setPanel("delete")}><Trash2 /> Delete</button> :
                    <button type="button" aria-label="Report story" onClick={() => setPanel("report")}><Flag /> Report</button>)}
            </footer>
            {count > 1 && <nav aria-label="Story navigation">
                <button type="button" disabled={index === 0} aria-label="Previous story" onClick={onPrevious}><ChevronLeft /></button>
                <button type="button" aria-label={hasNext ? "Next story" : "Finish stories"} onClick={onNext}><ChevronRight /></button>
            </nav>}
        </div>
        {item?.mine && panel === "delete" &&
            <DeleteStory id={id} onCancel={() => setPanel(null)} onDeleted={onClose} />}
        {item && !item.mine && panel === "report" &&
            <ReportDialog source="story" onReport={report} onClose={() => setPanel(null)}>
                <figure className="report-post-preview"><PostPhoto post={item} story /><figcaption>{item.alt}</figcaption></figure>
                {item.caption && <blockquote>{item.caption}</blockquote>}
            </ReportDialog>}
    </>;
}

// Block the native click synthesized after a touch that dismissed the viewer.
// Also consume a fast second tap, without stealing keyboard activation.
function guardFeed() {
    const stop = event => {
        if (event.type === "click" && event.detail === 0) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    const guard = new AbortController();
    for (const type of ["pointerdown", "pointerup", "click", "touchstart"]) {
        window.addEventListener(type, stop, { capture: true, passive: false, signal: guard.signal });
    }
    setTimeout(() => guard.abort(), 320);
}

export default function StoryViewer({ ids, start, onClose: dismiss }) {
    function onClose() { guardFeed(); dismiss(); }
    const [index, setIndex] = useState(() => ids.indexOf(start));
    const [paused, setPaused] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const id = ids[index];
    return <Modal className="story-viewer" label="Story viewer" onDismiss={onClose}>
        <StorySlide key={id} id={id} index={index} count={ids.length}
            onNext={() => index + 1 < ids.length ? setIndex(index + 1) : onClose()}
            onPrevious={() => { if (index > 0) setIndex(index - 1); }}
            paused={paused} onToggle={() => setPaused(value => !value)} onClose={onClose} />
    </Modal>;
}

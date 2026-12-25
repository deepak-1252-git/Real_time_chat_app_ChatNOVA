import { useEffect, useRef, useState } from "react";
import { Eye, X } from "lucide-react";
import { reactions } from "../chat/messageActions";
import Avatar from "../globalcomp/Avatar";
import Modal from "../media/Modal";
import { storiesApi } from "./postsApi";

export default function StoryAudience({ item, open, onOpen, onClose }) {
    const [viewers, setViewers] = useState(null);
    const [reaction, setReaction] = useState(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const revision = useRef(0);
    const { _id: id, mine } = item;

    useEffect(() => {
        const controller = new AbortController();
        const sequence = ++revision.current;
        if (!mine && document.hidden) {
            const show = () => { if (!document.hidden) setRetry(n => n + 1); };
            document.addEventListener("visibilitychange", show, { signal: controller.signal });
            return () => controller.abort();
        }
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
        setError("");
        storiesApi(id + (mine ? "/viewers" : "/view"), { signal, method: mine ? "GET" : "PUT" })
            .then(res => res.json()).then(data => {
                if (sequence !== revision.current) return;
                if (mine) setViewers(data.viewers);
                else setReaction(data.reaction);
            }).catch(() => {
                if (!controller.signal.aborted && sequence === revision.current) setError("Couldn’t refresh.");
            });
        return () => controller.abort();
    }, [id, mine, open, retry]);

    const [burst, setBurst] = useState(null);
    const [busy, setBusy] = useState(false);
    async function react(emoji) {
        if (busy) return;
        const sequence = ++revision.current;
        const previous = reaction;
        const next = previous === emoji ? null : emoji;
        setReaction(next);
        setBurst(next ? { emoji, sequence } : null);
        setBusy(true);
        setError("");
        try {
            const response = await storiesApi(id + "/view", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reaction: next }),
                signal: AbortSignal.timeout(10000)
            });
            const data = await response.json();
            if (revision.current === sequence) setReaction(data.reaction);
        } catch { setReaction(previous); setBurst(null); setError("Couldn’t save. Tap an emoji to retry."); }
        finally { setBusy(false); }
    }
    const retryButton = error && <button type="button" onClick={() => setRetry(n => n + 1)}>{error} Retry</button>;
    if (!mine) return <div className="story-reactions" role="group" aria-label="Story reactions">
        {burst && <span key={burst.sequence} className="story-burst" aria-hidden="true" onAnimationEnd={() => setBurst(null)}>{burst.emoji}</span>}
        {reactions.map(emoji => <button type="button" disabled={busy} key={emoji} aria-pressed={reaction === emoji}
            onClick={() => react(emoji)}>{emoji}</button>)}
        {error && <span role="status">{error}</span>}
    </div>;
    return <>
        <button type="button" aria-label="View story viewers" onClick={onOpen} className="story-eyes">
            <Eye size={18}/> {viewers?.length ?? (error ? "Retry" : "…")}
        </button>
        {open && <Modal className="story-viewers" label="Story viewers" onDismiss={onClose}>
            <header><h3>Viewed by {viewers?.length ?? "…"}</h3>
                <button type="button" aria-label="Close viewers" onClick={onClose}><X/></button></header>
            {retryButton}
            {viewers?.length === 0 && <p>No views yet</p>}
            {viewers?.map(person => <div key={person.username}>
                <Avatar name={person.username} src={person.profilePicture} size={38}/>
                <span dir="auto">{person.username}</span><b>{person.reaction}</b>
            </div>)}
        </Modal>}
    </>;
}

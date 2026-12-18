import { updatePost, refresh as invalidate } from "../../cache/client";
import { useEffect, useRef, useState } from "react";
import { Bookmark } from "lucide-react";
import { postActionState } from "./postsApi";
import "../../styles/post-like.css";

export default function PostSaveButton({ post, readAt, refresh, onRemoved }) {
    const [confirmed, setConfirmed] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const active = useRef(null);
    useEffect(() => () => active.current?.abort(), []);
    const saved = confirmed && confirmed.at >= readAt ? confirmed.saved : post.saved;

    async function toggle() {
        if (active.current) return;
        const desired = !saved;
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        setError("");
        const read = method => postActionState(post._id + "/save", method, controller.signal);
        try {
            let result;
            try {
                result = await read(desired ? "PUT" : "DELETE");
            } catch (err) {
                if (controller.signal.aborted) return;
                if (err.status === 404 || err.status === 401) { refresh(); return; }
                // A missing response can follow a committed write. Check before another tap.
                result = await read("GET");
            }
            if (controller.signal.aborted) return;
            updatePost(post._id, { saved: result.saved });
            invalidate("saved");
            setConfirmed({ saved: result.saved, at: performance.now() });
            if (result.saved !== desired) setError("Change was not saved. Try again.");
            if (!result.saved && onRemoved) onRemoved();
        } catch (err) {
            if (controller.signal.aborted) return;
            if (err.status === 404 || err.status === 401) { refresh(); return; }
            setError("Could not confirm the change. Check your connection and try again.");
        } finally {
            active.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    return <div className="post-like">
        <button type="button" aria-label="Save post" aria-pressed={saved} aria-disabled={busy} onClick={toggle}>
            <Bookmark size={18} aria-hidden="true" fill={saved ? "currentColor" : "none"} />
            {busy ? (saved ? "Removing…" : "Saving…") : saved ? "Saved" : "Save"}
        </button>
        {error && <p role="status">{error}</p>}
    </div>;
}

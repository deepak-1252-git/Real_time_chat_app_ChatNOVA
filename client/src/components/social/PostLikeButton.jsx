import { updatePost } from "../../cache/client";
import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { postActionState } from "./postsApi";
import "../../styles/post-like.css";

export default function PostLikeButton({ post, readAt, refresh }) {
    const [local, setLocal] = useState(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const request = useRef(null);
    useEffect(() => () => request.current?.abort(), []);
    const state = local && (busy || local.at >= readAt) ? local : post.reaction;

    async function change() {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        const liked = !state.liked;
        setBusy(true); setMessage("");
        setLocal({ liked, count: Math.max(0, state.count + (liked ? 1 : -1)), at: performance.now() });
        const reaction = method => postActionState(post._id + "/like", method, controller.signal);
        try {
            let confirmed;
            try {
                confirmed = await reaction(liked ? "PUT" : "DELETE");
            } catch (err) {
                if (controller.signal.aborted) return;
                if (err.status === 404 || err.status === 401) { refresh(); return; }
                // A lost confirmation can follow a successful write. Read before inviting another tap.
                confirmed = await reaction("GET");
                if (!controller.signal.aborted && confirmed.liked !== liked) setMessage("Change was not saved. Try again.");
            }
            if (!controller.signal.aborted) {
                updatePost(post._id, { reaction: confirmed });
                setLocal({ ...confirmed, at: performance.now() });
            }
        } catch (err) {
            if (controller.signal.aborted) return;
            if (err.status === 404 || err.status === 401) { refresh(); return; }
            setLocal(null);
            setMessage("Could not confirm the like. Check your connection and try again.");
        } finally {
            if (!controller.signal.aborted) setBusy(false);
            request.current = null;
        }
    }
    return <div className="post-like">
        <button type="button" className="post-icon post-heart" title={state.liked ? "Unlike" : "Like"} aria-label="Like post" aria-pressed={state.liked} aria-disabled={busy} onClick={change}>
            <Heart size={23} aria-hidden="true" fill={state.liked ? "currentColor" : "none"} />
        </button>
        <span aria-live="polite" aria-atomic="true">{state.count} {state.count === 1 ? "like" : "likes"}</span>
        {message && <p role="status">{message}</p>}
    </div>;
}

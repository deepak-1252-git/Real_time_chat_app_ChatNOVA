import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { postsApi } from "./postsApi";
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
        async function reaction(method) {
            const attempt = new AbortController();
            const cancel = () => attempt.abort();
            controller.signal.addEventListener("abort", cancel, { once: true });
            const timer = window.setTimeout(cancel, 8000);
            try {
                const response = await postsApi(post._id + "/like", { method, signal: attempt.signal });
                return await response.json();
            } finally {
                window.clearTimeout(timer);
                controller.signal.removeEventListener("abort", cancel);
            }
        }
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
            if (!controller.signal.aborted) setLocal({ ...confirmed, at: performance.now() });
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
        <button type="button" aria-label="Like post" aria-pressed={state.liked} aria-disabled={busy} onClick={change}>
            <Heart size={18} aria-hidden="true" fill={state.liked ? "currentColor" : "none"} />
            {state.liked ? "Liked" : "Like"}
        </button>
        <span aria-live="polite" aria-atomic="true">{state.count} {state.count === 1 ? "like" : "likes"}</span>
        {message && <p role="status">{message}</p>}
    </div>;
}

import { generation, updatePost } from "../../cache/client";
import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { likeQueue } from "./likeQueue";
import { postActionState } from "./postsApi";
import "../../styles/post-like.css";

export default function PostLikeButton({ post, readAt, refresh, likeRef, compact = false }) {
    const [local, setLocal] = useState(null);
    const [message, setMessage] = useState("");
    const change = useRef(null);
    const state = local && (local.pending || local.at >= readAt) ? local : post.reaction;
    const latest = useRef(state);
    useLayoutEffect(() => { latest.current = state; }, [state]);
    const reload = useRef(refresh);
    useLayoutEffect(() => { reload.current = refresh; }, [refresh]);
    useLayoutEffect(() => {
        let mounted = true;
        const session = generation();
        const request = method => {
            if (generation() !== session) throw Error("Session changed");
            return postActionState(post._id + "/like", method, AbortSignal.timeout(12000));
        };
        change.current = likeQueue(() => latest.current, async liked => {
            try { return await request(liked ? "PUT" : "DELETE"); }
            catch (err) {
                if ([401, 403, 404].includes(err.status)) throw err;
                // A timed-out mutation may have committed.
                return request("GET");
            }
        }, value => {
            latest.current = value;
            if (mounted) { setMessage(""); setLocal({ ...value, pending: true }); }
        }, (value, error) => {
            if (session !== generation()) return;
            const confirmed = { count: value.count, liked: value.liked };
            latest.current = confirmed;
            updatePost(post._id, { reaction: confirmed });
            if (mounted) {
                setLocal({ ...confirmed, at: performance.now() });
                if (error) { setMessage("Couldn’t save your like. Try again."); reload.current(); }
            }
        });
        return () => { mounted = false; };
    }, [post._id]);
    useImperativeHandle(likeRef, () => () => change.current(true), []);
    return <div className="post-like">
        <button type="button" className="post-icon post-heart" title={state.liked ? "Unlike" : "Like"}
            aria-label="Like post" aria-pressed={state.liked} onClick={() => change.current()}>
            <Heart size={23} aria-hidden="true" fill={state.liked ? "currentColor" : "none"} />
        </button>
        <span aria-live="polite" aria-atomic="true">{state.count}{!compact && (state.count === 1 ? " like" : " likes")}</span>
        {message && <p role="status">{message}</p>}
    </div>;
}

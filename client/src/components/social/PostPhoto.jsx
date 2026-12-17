import PhotoViewer from "../globalcomp/PhotoViewer";
import { useEffect, useState } from "react";
import { postsApi, storiesApi } from "./postsApi";

export default function PostPhoto({ post, story = false }) {
    const [src, setSrc] = useState("");
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        let url;
        setSrc(""); setError("");
        async function load() {
            try {
                const request = story ? storiesApi : postsApi;
                const response = await request(post._id + "/photo", { signal: controller.signal });
                const bytes = await response.blob();
                if (!controller.signal.aborted) {
                    url = URL.createObjectURL(bytes);
                    setSrc(url);
                }
            } catch (err) { if (!controller.signal.aborted) setError(err.message); }
        }
        load();
        return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
    }, [post._id, attempt, story]);
    return <div className="post-image">{src ? <PhotoViewer src={src} alt={post.alt} /> :
        error ? <><span>{error}</span><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry photo</button></> :
        <span>Loading photo…</span>}</div>;
}

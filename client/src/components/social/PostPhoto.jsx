import { useEffect, useRef, useState } from "react";
import PhotoViewer from "../globalcomp/PhotoViewer";
import { useMedia } from "../../cache/useMedia";
import { postsApi, storiesApi } from "./postsApi";

export default function PostPhoto({ post, story = false, overlay = false }) {
    const box = useRef(null);
    const [near, setNear] = useState(!window.IntersectionObserver);
    useEffect(() => {
        if (!window.IntersectionObserver) return;
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting),
            { rootMargin: "650px 0px" });
        observer.observe(box.current);
        return () => observer.disconnect();
    }, []);
    return <div ref={box} className={overlay ? "post-image story-photo" : "post-image"}>
        {near && <Picture post={post} story={story} overlay={overlay}/>}
    </div>;
}

function Picture({ post, story, overlay }) {
    const request = story ? storiesApi : postsApi;
    const { url, error, open } = useMedia(["media", story ? "story" : "post", post._id],
        signal => request(post._id + "/photo", { signal }));
    return url ? <PhotoViewer src={url} alt={post.alt} caption={overlay ? post.caption : undefined} /> :
        error ? <><span>{error}</span><button type="button" onClick={open}>Retry photo</button></> :
        <span>Loading photo…</span>;
}

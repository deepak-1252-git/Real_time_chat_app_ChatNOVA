import { useEffect, useEffectEvent, useRef } from "react";

export default function MorePosts({ posts }) {
    const end = useRef(null);
    const load = useEffectEvent(() => {
        if (posts.more && !posts.busy && !posts.error) posts.next();
    });
    const enabled = posts.more && !posts.busy && !posts.error && !posts.offline;
    useEffect(() => {
        if (!enabled || !end.current || !window.IntersectionObserver) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) load();
        }, { rootMargin: "320px 0px" });
        observer.observe(end.current);
        return () => observer.disconnect();
    }, [enabled, posts.entries.length]);
    if (posts.offline) return <p role="status">Reconnect to load posts.</p>;
    if (posts.error) return <div className="feed-retry">
        <button type="button" onClick={posts.more ? posts.next : posts.restart}>Retry posts</button>
        {posts.more && <button type="button" onClick={posts.restart}>Refresh list</button>}
    </div>;
    if (posts.busy) return <p className="post-loading" role="status">Loading posts…</p>;
    return posts.more && <div className="post-loading" ref={end}>
        <button type="button" onClick={posts.next}>Load more posts</button>
    </div>;
}

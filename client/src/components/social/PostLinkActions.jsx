import { useRef, useState } from "react";
import { postPath } from "../../auth/postLinks";
import "../../styles/post-links.css";

export default function PostLinkActions({ id, currentPage = false }) {
    const path = postPath(id);
    const [status, setStatus] = useState("");
    const [manual, setManual] = useState(false);
    const input = useRef(null);
    if (!path) return null;
    const url = new URL(path, location.origin).href;

    async function copy() {
        try {
            await navigator.clipboard.writeText(url);
            setManual(false);
            setStatus("Post link copied.");
        } catch {
            setManual(true);
            setStatus("Select and copy the link below.");
            requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
        }
    }
    return <div className="post-links">
        {!currentPage && <a href={path} target="_blank" rel="noopener noreferrer" aria-label="Open post in a new tab">Open post</a>}
        <button type="button" onClick={copy}>Copy post link</button>
        {status && <p role="status">{status}</p>}
        {manual && <input ref={input} value={url} readOnly aria-label="Post link" onFocus={event => event.target.select()} />}
    </div>;
}

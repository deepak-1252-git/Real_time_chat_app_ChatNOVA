import { Flag } from "lucide-react";
import { useRef, useState } from "react";
import ReportDialog from "../safety/MessageReportDialog";
import PostPhoto from "./PostPhoto";
import { postsApi } from "./postsApi";

export default function PostReportButton({ post }) {
    const [open, setOpen] = useState(false);
    const trigger = useRef(null);
    function close() {
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
    async function report(feedback, signal) {
        const response = await postsApi(post._id + "/reports", { method: "POST", signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(feedback) });
        return response.json();
    }
    return <>
        <button type="button" ref={trigger} aria-haspopup="dialog" onClick={() => setOpen(true)}><Flag size={18}/> Report post</button>
        {open && <ReportDialog source="post" onReport={report} onClose={close}>
            <figure className="report-post-preview"><PostPhoto post={post} />
                <figcaption dir="auto">{post.alt}</figcaption></figure>
            {post.caption && <blockquote dir="auto">{post.caption}</blockquote>}
        </ReportDialog>}
    </>;
}

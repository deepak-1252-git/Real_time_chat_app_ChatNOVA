import { useId, useRef, useState } from "react";
import { Globe2, LockKeyhole } from "lucide-react";
import { postsApi } from "./postsApi";
import "../../styles/audience.css";

export default function MakePublic({ post, owner }) {
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const heading = useId();
    const trigger = useRef(null);
    if (!owner || !["self", "followers"].includes(post.audience)) return null;

    async function publish() {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await postsApi(post._id + "/audience", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ audience: "everyone", confirm: true }),
                signal: AbortSignal.timeout(15000)
            });
        } catch (err) {
            setError(err.status ? err.message : "Could not confirm visibility. Refresh or try again.");
        } finally { setBusy(false); }
    }
    function cancel() {
        setConfirm(false);
        setError("");
        requestAnimationFrame(() => trigger.current?.focus());
    }

    return <div className="post-visibility" role="group" aria-label="Post visibility">
        {!confirm ? <button ref={trigger} type="button" onClick={() => setConfirm(true)}>
            <Globe2 size={16} aria-hidden="true" /> Make public
        </button> : <>
            <strong id={heading}><LockKeyhole size={15} aria-hidden="true" /> Share this post?</strong>
            <p>Everyone signed in can see the photo, description and caption, except blocked accounts.
                Earlier comments stay private. You can delete the post, but you can’t switch it back to private.</p>
            <div>
                <button type="button" autoFocus disabled={busy} onClick={cancel}>Cancel</button>
                <button className="confirm-share" aria-describedby={heading} type="button" disabled={busy} onClick={publish}>
                    {busy ? "Sharing…" : "Confirm public"}
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
        </>}
    </div>;
}

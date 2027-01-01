import { useEffect, useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { sharedBlob, sharedMedia, stickerBlob } from "../media/stickers";
import Modal from "../media/Modal";

export function SharedSticker({ contacts, groups, onSend }) {
    const [file, setFile] = useState(null);
    const [error, setError] = useState("");
    const [recipient, setRecipient] = useState("");
    useEffect(() => {
        let mounted = true;
        const listener = sharedMedia.addListener("sticker", async () => {
            if (!mounted) return;
            try {
                const blob = sharedBlob(await sharedMedia.takeSticker());
                if (!mounted || !blob) return;
                setRecipient("");
                setError("");
                setFile(blob);
            } catch (err) { if (mounted) setError(err.message || "Could not open sticker."); }
        });
        return () => { mounted = false; listener.then(handle => handle.remove()).catch(() => {}); };
    }, []);
    if (error) return <Modal label="Shared image" className="sticker-review" onDismiss={() => setError("")}>
        <p role="alert">{error}</p><button onClick={() => setError("")}>Close</button>
    </Modal>;
    if (!file) return null;
    const peers = contacts.map(person => ({ key: person.userId, name: person.username, peer: person.userId }));
    const threads = groups.rows.filter(row => row.membership && row.role !== "invited")
        .map(row => ({ key: "group:" + row.id, name: "Group · " + row.name,
            thread: { id: row.id, name: row.name, membership: row.membership } }));
    const choices = [...peers, ...threads];
    const target = choices.find(row => row.key === recipient);
    return <StickerPreview file={file} onClose={() => setFile(null)} enabled={!!target}
        onSend={blob => { onSend({ blob, kind: "sticker", peer: target.peer, thread: target.thread }); setFile(null); }}>
        <select aria-label="Send sticker to" value={recipient} onChange={e => setRecipient(e.target.value)}>
            <option value="">Choose a chat</option>
            {choices.map(row => <option value={row.key} key={row.key}>{row.name}</option>)}
        </select>
        {groups.more && <button type="button" disabled={groups.busy} onClick={groups.loadMore}>More groups</button>}
    </StickerPreview>;
}

export default function StickerPreview({ file, onClose, onSend, enabled = true, children }) {
    const [preview, setPreview] = useState(null);
    const [error, setError] = useState("");
    const sent = useRef(false);
    useEffect(() => {
        let live = true, url;
        setError("");
        sent.current = false;
        stickerBlob(file).then(blob => {
            if (!live) return;
            url = URL.createObjectURL(blob);
            setPreview({ file, blob, url });
        }).catch(() => { if (live) setError("Choose a PNG, WebP, JPEG or GIF up to 10 MB and 25 MP."); });
        return () => { live = false; if (url) URL.revokeObjectURL(url); };
    }, [file]);
    function send() {
        if (!enabled || preview?.file !== file || sent.current) return;
        sent.current = true;
        try { onSend(preview.blob); }
        catch (err) { sent.current = false; setError(err.message || "Could not queue sticker."); }
    }
    return <Modal label="Send sticker" className="sticker-review" onDismiss={onClose}>
        <h2>Send sticker</h2>
        {preview?.file === file && <img src={preview.url} alt="Sticker preview"/>}
        {children}
        <small>Sent stickers stay in Saved on this device, even after the message expires.</small>
        {error && <p role="alert">{error}</p>}
        <footer><button type="button" onClick={onClose}>Cancel</button>
            <button type="button" onClick={send} disabled={!enabled || preview?.file !== file}>
                <SendHorizontal size={17}/> Send sticker
            </button></footer>
    </Modal>;
}

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bookmark, ChevronDown, ClipboardPaste, LayoutGrid, Minus, Smile, StickerIcon } from "lucide-react";
import { useTheme } from "../../theme";
import { loadStickers, removeSticker, savedKey } from "../media/savedStickers";
import { pasteSticker } from "../media/stickers";
import { stickerIds } from "./interactions";
import { Sticker } from "./MessageTools";
import "../../styles/sticker-tray.css";

const EmojiPicker = lazy(() => import("emoji-picker-react"));
const cats = stickerIds.filter(id => !id.startsWith("fox-"));
const foxes = stickerIds.filter(id => id.startsWith("fox-"));
const packs = { All: stickerIds, Saved: [], Cats: cats, Foxes: foxes };

function SavedTile({ row, index, editing, onPick }) {
    const image = useRef(null);
    useEffect(() => {
        const url = URL.createObjectURL(row.blob);
        image.current.src = url;
        return () => URL.revokeObjectURL(url);
    }, [row.blob]);
    return <button type="button" aria-label={(editing ? "Remove" : "Send") + " saved sticker " + (index + 1)}
        onClick={() => onPick(row)}>
        <img ref={image} alt="" loading="lazy" draggable="false"/>
        {editing && <span className="tray-remove"><Minus size={14}/></span>}
    </button>;
}

export default function StickerTray({ tray, owner, onClose, onPreview, onPaste, onSticker, onSaved, onEmoji }) {
    const theme = useTheme();
    const [emoji, setEmoji] = useState(false);
    const [pack, setPack] = useState("All");
    const [editing, setEditing] = useState(false);
    const [pasting, setPasting] = useState(false);
    const [error, setError] = useState("");
    const saved = useQuery({
        queryKey: savedKey(owner), queryFn: () => loadStickers(owner),
        enabled: Boolean(owner), staleTime: 0, gcTime: 0
    });
    const rows = saved.data || [];
    const showSaved = pack === "All" || pack === "Saved";

    async function readClipboard() {
        const panel = tray.current;
        setPasting(true);
        setError("");
        try {
            const image = await pasteSticker();
            if (image && panel?.isConnected) onPreview(image);
        } catch {
            setError("Copy an image and allow clipboard access, or paste into Message.");
        } finally {
            setPasting(false);
        }
    }
    async function pick(row) {
        setError("");
        try {
            if (editing) {
                await removeSticker(owner, row.id);
                if (rows.length === 1) setEditing(false);
            } else onSaved(row.blob);
        } catch (err) {
            setError(editing ? "Couldn’t remove sticker." : err.message || "Couldn’t queue sticker.");
        }
    }
    function switchMode(showEmoji) {
        setError("");
        setEditing(false);
        setEmoji(showEmoji);
    }

    return <section className="nova-tray" aria-label="Stickers and emoji" ref={tray}
        onPaste={onPaste} onDragOver={event => event.preventDefault()} onDrop={onPaste}>
        <div className="tray-head">
            <button type="button" className="tray-icon" title="Paste sticker" aria-label="Paste sticker"
                onClick={readClipboard} disabled={pasting}><ClipboardPaste size={20}/></button>
            <div className="tray-tabs">
                <button type="button" aria-pressed={!emoji} onClick={() => switchMode(false)}>
                    <StickerIcon size={18}/>Stickers</button>
                <button type="button" aria-pressed={emoji} onClick={() => switchMode(true)}>
                    <Smile size={18}/>Emoji</button>
            </div>
            <button type="button" className="tray-icon" title="Hide panel" aria-label="Hide panel"
                onClick={onClose}><ChevronDown size={22}/></button>
        </div>
        {error && <p className="tray-note" role="alert">{error}</p>}
        {emoji ? <div className="tray-emoji">
            <Suspense fallback={<p className="tray-note" role="status">Loading emoji…</p>}>
                <EmojiPicker onEmojiClick={onEmoji} theme={theme} emojiStyle="native"
                    width="100%" height="100%" autoFocusSearch={false} searchDisabled
                    previewConfig={{ showPreview: false }} />
            </Suspense>
        </div> : <>
            <div className="tray-scroll" key={pack}>
                {showSaved && saved.isError && <p className="tray-note" role="alert">Saved stickers are unavailable on this device.</p>}
                {pack === "Saved" && !rows.length && !saved.isError && <p className="tray-note" role="status">
                    {saved.isLoading ? "Loading…" : "Send a pasted or imported sticker to keep it here."}
                </p>}
                <div className="tray-grid">
                    {showSaved && rows.map((row, index) => <SavedTile key={row.id} row={row}
                        index={index} editing={editing} onPick={pick}/>)}
                    {packs[pack].map(id => <button key={id} type="button" aria-label={"Send " + id + " sticker"}
                        onClick={() => onSticker(id)}><Sticker id={id}/></button>)}
                </div>
            </div>
            <div className="tray-packs" role="group" aria-label="Sticker packs">
                {Object.keys(packs).map(name => <button key={name} type="button" aria-pressed={pack === name}
                    aria-label={name + " stickers"} title={name}
                    onClick={() => { setPack(name); setEditing(false); setError(""); }}>
                    {name === "All" ? <LayoutGrid size={19}/> : name === "Saved" ? <Bookmark size={18}/>
                        : <Sticker id={packs[name][0]}/>}
                    {name === "Saved" && "Saved"}
                </button>)}
                {pack === "Saved" && rows.length > 0 && <button type="button" className="tray-edit"
                    onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit"}</button>}
            </div>
        </>}
    </section>;
}

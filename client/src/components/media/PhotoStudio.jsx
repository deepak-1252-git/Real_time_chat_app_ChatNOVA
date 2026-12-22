import { useCallback, useContext, useRef, useState } from "react";
import { ArrowLeft, Check, Crop, Pencil, RotateCcw, Type, Undo2, X } from "lucide-react";
import ImageCropper from "./ImageCropper";
import Modal from "./Modal";
import { DiscardDraft } from "./PhotoDialog";
import { paintCaption } from "./postText";
import { paintStrokes } from "./editGeometry";
import { PublishContext } from "../social/publishContext";
import "../../styles/studio.css";

const ratios = { story: [9, 16], post: [4, 5] };
const colors = ["#ffffff", "#161c20", "#f43f5e", "#ffcc4d", "#37e5ab", "#62b5ff", "#ce9aff"];
const tools = [[Crop, "crop", "Crop"], [Type, "text", "Text"], [Pencil, "draw", "Draw"]];
const initial = story => ({ x: .5, y: story ? .97 : .65, angle: 0, scale: 1, color: "#ffffff", text: "" });

export default function PhotoStudio({ initialPhoto, kind, onClose, onQueued }) {
    const story = kind === "story";
    const editor = useRef(null);
    const enqueue = useContext(PublishContext);
    const [view, setView] = useState({ zoom: 1 });
    const [tool, setTool] = useState("crop");
    const [overlay, setOverlay] = useState(() => initial(story));
    const [editing, setEditing] = useState(false);
    const [color, setColor] = useState("#ffcc4d");
    const [size, setSize] = useState(4);
    const [strokes, setStrokes] = useState([]);
    const [details, setDetails] = useState(false);
    const [caption, setCaption] = useState("");
    const [alt, setAlt] = useState("");
    const [comments, setComments] = useState(true);
    const [ready, setReady] = useState(false);
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [error, setError] = useState("");
    const paint = useCallback((ctx, w, h) => {
        paintStrokes(ctx, w, strokes);
        paintCaption(ctx, w, h, overlay);
    }, [strokes, overlay]);

    function draw(p, begin) {
        setStrokes(old => {
            if (begin) return [...old, { size, color, points: [p] }];
            const line = old.at(-1);
            if (!line) return old;
            return [...old.slice(0, -1), { ...line, points: [...line.points, p] }];
        });
    }
    function back() {
        if (busy) return;
        if (editing) setEditing(false);
        else if (details) setDetails(false);
        else if (overlay.text || strokes.length || caption || alt || view.cx !== undefined) setConfirm(true);
        else onClose();
    }
    function choose(key) {
        setTool(key);
        setEditing(key === "text" && (!overlay.text || tool === "text"));
    }
    function changeText(event) {
        const text = event.target.value;
        if (story && (text.match(/\S+/gu)?.length || 0) > 20) {
            setError("Your story can have up to 20 words.");
            return;
        }
        setError("");
        setOverlay({ ...overlay, text });
    }
    async function share() {
        if (busy || !ready) return;
        if (!story && !details) { setDetails(true); return; }
        const fields = story ? { caption: overlay.text.trim(), captionEmbedded: "true" } :
            { caption: caption.trim(), audience: "everyone", alt: alt.trim() || overlay.text.trim().slice(0, 160) || "Photo post",
                ...(!comments && { commentsEnabled: "false" }) };
        setBusy(true);
        setError("");
        try {
            const photo = await editor.current.exportPhoto();
            await enqueue(kind, fields, photo);
            onQueued();
        } catch (err) { setError(err.message || "Couldn’t prepare the photo."); setBusy(false); }
    }
    const hint = tool === "crop" ? "Drag & pinch to crop" : tool === "draw" ? "Draw on the photo" : "Drag, pinch or rotate text";
    return <Modal className="photo-studio" label={story ? "Edit story" : "Edit post"} onDismiss={back}>
        <div className="studio-shell" data-details={details} data-tool={tool}>
            <header>
                <button type="button" aria-label="Go back" onClick={back} disabled={busy}><ArrowLeft/></button>
                <strong>{story ? "Story" : "Post"} · {ratios[kind].join(":")}</strong>
                <button type="button" className="studio-share" disabled={busy || !ready || editing} onClick={share}>
                    {busy ? "Saving…" : story ? "Share story" : details ? "Publish post" : "Next"}
                </button>
            </header>
            <div className="studio-image">
                <ImageCropper file={initialPhoto} ratio={ratios[kind]} view={view} onChange={setView}
                    ref={editor} paint={paint} onReady={setReady} onError={setError} tool={tool}
                    disabled={busy || editing || details} onText={setOverlay} overlay={overlay} onDraw={draw}/>
                {!ready && !error && <span role="status">Preparing photo…</span>}
                {editing && <div className="studio-write">
                    <textarea autoFocus dir="auto" value={overlay.text} maxLength={story ? 500 : 160}
                        aria-label={story ? "Story caption" : "Text on photo"} placeholder="Type on the photo" onChange={changeText}/>
                    <div><small>{story ? (overlay.text.match(/\S+/gu)?.length || 0) + " / 20 words" :
                        overlay.text.length + " / 160"}</small>
                        <button type="button" onClick={() => { setEditing(false); setError(""); }}><Check size={18}/> Done</button>
                    </div>
                </div>}
            </div>
            {error && <p role="alert">{error}</p>}
            {details ? <section className="studio-details">
                <label>Caption<textarea maxLength={500} dir="auto" value={caption} onChange={e => setCaption(e.target.value)}
                    placeholder="Write a caption…"/></label>
                <label>Image description<input maxLength={160} value={alt} dir="auto" onChange={e => setAlt(e.target.value)}
                    placeholder="Describe this photo for screen readers"/></label>
                <label><input type="checkbox" checked={comments} onChange={e => setComments(e.target.checked)}/> Allow comments</label>
                <small>Visible to everyone signed in</small>
            </section> :
            <footer>
                {tool !== "crop" && <div className="studio-palette">
                    {colors.map(value => <button type="button" key={value} aria-label={"Color " + value}
                        style={{ "--ink": value }} aria-pressed={value === (tool === "draw" ? color : overlay.color)}
                        onClick={() => tool === "draw" ? setColor(value) : setOverlay({ ...overlay, color: value })}/>)}
                </div>}
                <div className="studio-options">
                    {tool === "draw" ? <>
                        {[2, 4, 8, 14].map(n => <button type="button" key={n} aria-label={"Brush size " + n}
                            aria-pressed={size === n} onClick={() => setSize(n)}><i style={{ width: n, height: n }}/></button>)}
                        <button type="button" disabled={!strokes.length} onClick={() => setStrokes(old => old.slice(0, -1))}>
                            <Undo2 size={17}/> Undo</button>
                    </> : <>
                        <small>{hint}</small>
                        {tool === "crop" ? <button type="button" onClick={() => setView({ zoom: 1 })}>
                            <RotateCcw size={16}/> Reset</button> :
                            <button type="button" aria-label="Remove text" onClick={() => {
                                setOverlay(initial(story)); setEditing(false); setError("");
                            }}><X size={17}/></button>}
                    </>}
                </div>
                <nav aria-label="Photo tools">
                    {tools.map(([Icon, key, name]) => <button type="button" key={key} aria-pressed={tool === key}
                        onClick={() => choose(key)}><Icon size={19}/>{name}</button>)}
                </nav>
                <small>{story ? "Connections · 24 hours" : "Visible to everyone signed in"}</small>
            </footer>}
        </div>
        {confirm && <DiscardDraft kind={kind} onKeep={() => setConfirm(false)} onDiscard={onClose}/>}
    </Modal>;
}

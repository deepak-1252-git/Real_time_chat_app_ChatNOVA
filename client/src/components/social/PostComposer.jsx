import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Globe2, Images, Send } from "lucide-react";
import ImageCropper from "../media/ImageCropper";
import { CropControls, DiscardDraft, PhotoArt, PhotoDialog } from "../media/PhotoDialog";
import { drawPostText } from "../media/postText";
import { validPhoto } from "../media/transfer";
import { publishPhoto } from "./publishPhoto";
import "../../styles/post-composer.css";

const ratio = [4, 5];
const titles = { choose: "Create post", crop: "Crop photo", text: "Add text", caption: "New post" };
const steps = ["crop", "text", "caption"];
const colors = { White: "#ffffff", Gold: "#ffdc83", Mint: "#8df5cc", Pink: "#ffb4d6" };
const initialOverlay = { text: "", color: colors.White, position: 0.5 };

function TextControls({ overlay, onChange, onNext }) {
    return <>
        <div className="story-line">
            <label htmlFor="post-text">Text on photo <small>(optional)</small></label>
            <small>{overlay.text.length}/120</small>
        </div>
        <textarea id="post-text" dir="auto" rows={3} maxLength={120} placeholder="Add a few words…"
            value={overlay.text} onChange={e => onChange({ ...overlay, text: e.target.value })} />
        <div className="post-colors" role="group" aria-label="Text color">
            {Object.entries(colors).map(([name, color]) => <button type="button" key={name}
                title={name} aria-label={name} aria-pressed={overlay.color === color}
                onClick={() => onChange({ ...overlay, color })}>
                <span style={{ backgroundColor: color }}>{overlay.color === color && <Check />}</span>
            </button>)}
        </div>
        <div className="post-positions" role="group" aria-label="Text position">
            {["Top", "Middle", "Bottom"].map((name, i) => <button type="button" key={name}
                aria-pressed={overlay.position === i / 2} onClick={() => onChange({ ...overlay, position: i / 2 })}>
                {name}
            </button>)}
        </div>
        <p className="story-note">Text becomes part of the photo.</p>
        <button type="button" className="story-primary" onClick={onNext}>Next <ArrowRight /></button>
    </>;
}

export default function PostComposer({ initialPhoto, onPublished, onClose }) {
    const gallery = useRef(null), editor = useRef(null);
    const draft = useRef({}), request = useRef(null);
    const [step, setStep] = useState(initialPhoto ? "crop" : "choose");
    const [file, setFile] = useState(initialPhoto || null);
    const [ready, setReady] = useState(false);
    const [view, setView] = useState({ zoom: 1 });
    const [overlay, setOverlay] = useState(initialOverlay);
    const [caption, setCaption] = useState("");
    const [alt, setAlt] = useState("");
    const [comments, setComments] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [confirm, setConfirm] = useState("");
    const locked = busy || uncertain;
    const paint = useCallback((ctx, width, height) => drawPostText(ctx, width, height, overlay), [overlay]);

    useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
    useEffect(() => {
        if (!file) return;
        function warn(event) { event.preventDefault(); event.returnValue = true; }
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [file]);

    const reset = useCallback((message = "") => {
        setFile(null);
        setReady(false);
        setStep("choose");
        setView({ zoom: 1 });
        setOverlay(initialOverlay);
        setCaption("");
        setAlt("");
        setComments(true);
        setError(message);
        setConfirm("");
        draft.current = {};
    }, []);

    function pick(event) {
        const photo = event.target.files?.[0];
        event.target.value = "";
        if (!photo) return;
        if (!validPhoto(photo)) return reset("Choose a JPEG or PNG up to 10 MB.");
        setError("");
        setFile(photo);
        setStep("crop");
    }

    function dismiss() {
        if (request.current) return;
        if (file) setConfirm("close");
        else onClose();
    }
    function back() {
        if (locked) return;
        setError("");
        if (step === "crop") setConfirm(initialPhoto ? "close" : "choose");
        else setStep(step === "caption" ? "text" : "crop");
    }
    function editImage(set, value) {
        draft.current = {};
        set(value);
    }
    async function publish() {
        if (!ready || request.current || step !== "caption") return;
        const controller = new AbortController();
        request.current = controller;
        const timer = setTimeout(() => controller.abort(), 90_000);
        setError("");
        setBusy(true);
        try {
            const fields = {
                audience: "everyone", caption: caption.trim(),
                alt: alt.trim() || overlay.text.trim() || "Photo post",
                ...(!comments && { commentsEnabled: "false" })
            };
            const id = await publishPhoto("post", draft.current, fields, editor.current, controller.signal);
            if (request.current === controller) onPublished(id);
        } catch (err) {
            if (request.current !== controller) return;
            // Only the publish request can create a post. A failed export or
            // signing request can still be edited without risking a duplicate.
            const unknown = draft.current.submitted && (!err.status || err.status >= 500 || err.status === 408);
            if (unknown) setUncertain(true);
            setError(unknown ? "We couldn’t confirm publication. Retry to check this same post."
                : err.status ? err.message : "Couldn’t prepare or upload the photo. Please try again.");
        } finally {
            clearTimeout(timer);
            if (request.current === controller) {
                request.current = null;
                setBusy(false);
            }
        }
    }

    return <PhotoDialog label="Create post" className="post-editor" title={titles[step]}
        onBack={file ? back : null} onDismiss={dismiss} closeLabel="Close post editor" busy={busy} locked={locked}>
        <input type="file" ref={gallery} hidden accept="image/jpeg,image/png" aria-label="Post photo" onChange={pick}/>
        {!file ? <div className="story-choice">
            <PhotoArt />
            <h3>Choose a photo</h3>
            <p>Crop to 4:5, add text and write a caption.</p>
            {error && <p role="alert">{error}</p>}
            <button type="button" className="story-primary" onClick={() => gallery.current.click()}>
                <Images /> Choose from gallery
            </button>
            <small>JPEG or PNG · Up to 10 MB</small>
        </div> : <div className="story-edit">
            <div className="story-stage">
                <div className="story-stage-frame">
                    <ImageCropper ref={editor} file={file} ratio={ratio} view={view} previewLabel="Post preview"
                        onChange={value => editImage(setView, value)} onReady={setReady} onError={reset}
                        disabled={step !== "crop"} paint={step === "crop" ? undefined : paint}/>
                    {!ready && <span role="status">Preparing photo…</span>}
                </div>
            </div>
            <div className="story-controls">
                <div className="story-steps" aria-label="Post progress">
                    {steps.map((name, i) => <span key={name} data-current={i <= steps.indexOf(step)}
                        aria-current={step === name ? "step" : undefined}>
                        {i < steps.indexOf(step) ? <Check /> : i + 1} {["Crop", "Text", "Caption"][i]}
                    </span>)}
                </div>
                {step === "crop" && <CropControls view={view} ratio={ratio} ready={ready}
                    onChange={value => editImage(setView, value)} onNext={() => setStep("text")}/>}
                {step === "text" && <TextControls overlay={overlay} onChange={value => editImage(setOverlay, value)}
                    onNext={() => setStep("caption")}/>}
                {step === "caption" && <>
                    <div className="story-line">
                        <label htmlFor="post-caption">Caption <small>(optional)</small></label>
                        <small>{caption.length}/500</small>
                    </div>
                    <textarea id="post-caption" dir="auto" rows={3} maxLength={500} placeholder="Write a caption…"
                        value={caption} disabled={locked} onChange={e => setCaption(e.target.value)}/>
                    <label className="post-alt">Photo description <small>(optional)</small>
                        <input type="text" dir="auto" maxLength={160} value={alt} placeholder="Describe for screen readers"
                            disabled={locked} onChange={e => setAlt(e.target.value)}/>
                    </label>
                    <label className="post-comments-toggle">
                        <input type="checkbox" checked={comments} disabled={locked} onChange={e => setComments(e.target.checked)}/>
                        Allow comments
                    </label>
                    <div className="post-audience">
                        <Globe2 size={18}/>
                        <div><strong>Sab users dekh sakte hain</strong>
                            <small>Everyone signed in, except blocked accounts.</small>
                        </div>
                    </div>
                    {error && <p role="alert">{error}</p>}
                    <button type="button" className="story-primary" disabled={busy || !ready} onClick={publish}>
                        <Send /> {busy ? "Publishing…" : uncertain ? "Retry publish" : "Publish post"}
                    </button>
                </>}
            </div>
        </div>}
        {confirm && <DiscardDraft kind="post" uncertain={uncertain} onKeep={() => setConfirm("")}
            onDiscard={confirm === "choose" ? () => reset() : onClose}/>}
    </PhotoDialog>;
}

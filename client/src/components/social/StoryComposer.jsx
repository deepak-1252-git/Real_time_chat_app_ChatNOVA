import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Images, Send, UsersRound } from "lucide-react";
import ImageCropper from "../media/ImageCropper";
import LiveCamera from "../media/LiveCamera";
import { CropControls, DiscardDraft, PhotoArt, PhotoDialog } from "../media/PhotoDialog";
import TextOverlay from "../media/TextOverlay";
import { validPhoto } from "../media/transfer";
import { shareStory } from "./shareStory";

const ratio = [9, 16];
const initialView = { zoom: 1 };
const titles = { choose: "Create story", camera: "Camera", crop: "Crop photo", caption: "Your story" };

export default function StoryComposer({ onClose, onPublished, initialPhoto }) {
    const gallery = useRef(null), camera = useRef(null), editor = useRef(null);
    const request = useRef(null), draft = useRef({});
    const [step, setStep] = useState(initialPhoto ? "crop" : "choose");
    const [file, setFile] = useState(initialPhoto || null);
    const [ready, setReady] = useState(false);
    const [view, setView] = useState(initialView);
    const [caption, setCaption] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const editing = step === "crop" || step === "caption";
    const words = caption.match(/\S+/gu)?.length ?? 0;
    const tooLong = words > 20;
    const locked = busy || uncertain;

    useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

    const failed = useCallback(message => {
        setError(message);
        setReady(false);
        setFile(null);
        setStep("choose");
        draft.current = {};
    }, []);

    function select(photo) {
        if (!photo) return;
        if (!validPhoto(photo)) return failed("Choose a JPEG or PNG up to 10 MB.");
        setError("");
        setView(initialView);
        setReady(false);
        setFile(photo);
        draft.current = {};
        setStep("crop");
    }
    function pick(event) {
        select(event.target.files?.[0]);
        event.target.value = "";
    }
    function adjust(next) {
        setView(next);
        draft.current = {};
        setError("");
    }
    function back() {
        if (locked) return;
        setError("");
        if (step === "caption") setStep("crop");
        else if (initialPhoto && step === "crop") dismiss();
        else {
            setFile(null);
            setReady(false);
            draft.current = {};
            setStep("choose");
        }
    }
    function dismiss() {
        if (busy) return;
        if (file || caption.trim()) {
            if (step === "camera") setStep("choose");
            setConfirm(true);
        } else onClose();
    }
    async function publish() {
        if (request.current || !ready || tooLong) return;
        const controller = new AbortController();
        request.current = controller;
        const timeout = setTimeout(() => controller.abort(), 90_000);
        setBusy(true);
        setError("");
        try {
            const id = await shareStory(draft.current, caption.trim(), editor.current, controller.signal);
            if (request.current === controller) onPublished(id);
        } catch (err) {
            if (request.current !== controller) return;
            const unknown = draft.current.submitted && (!err.status || err.status >= 500);
            if (unknown) setUncertain(true);
            if (!uncertain && !unknown && err.status === 409) draft.current = {};
            setError(unknown ? "We couldn’t confirm sharing. Retry to check this same story."
                : err.status ? err.message : "Couldn’t prepare or upload your photo. Try again.");
        } finally {
            clearTimeout(timeout);
            if (request.current === controller) {
                request.current = null;
                setBusy(false);
            }
        }
    }

    return <PhotoDialog label="Create story" title={titles[step]} closeLabel="Close story editor"
        onDismiss={dismiss} busy={busy} locked={locked} onBack={step === "choose" ? null : back}>
        <input ref={gallery} type="file" hidden accept="image/jpeg,image/png" onChange={pick} aria-label="Story photo"/>
        <input ref={camera} type="file" hidden capture="environment" accept="image/*" onChange={pick} aria-label="Camera photo"/>
        {step === "choose" && <div className="story-choice">
            <PhotoArt />
            <h3>Share a moment</h3>
            <p>Only you and your connections can see your story for 24 hours.</p>
            {error && <p role="alert">{error}</p>}
            <button type="button" className="story-primary" onClick={() => gallery.current.click()}>
                <Images /> Choose from gallery
            </button>
            <button type="button" onClick={() => {
                if (navigator.mediaDevices?.getUserMedia) setStep("camera");
                else if ("capture" in camera.current) camera.current.click();
                else setError("Camera unavailable. Use your gallery or open ChatNOVA on HTTPS.");
            }}><Camera /> Open camera</button>
            <small>JPEG or PNG · Up to 10 MB</small>
        </div>}
        {step === "camera" && <LiveCamera onPhoto={select} onError={failed}
            onGallery={() => { back(); gallery.current.click(); }} />}
        {editing && <div className="story-edit">
            <div className="story-stage">
                <div className="story-stage-frame">
                    <ImageCropper file={file} ratio={ratio} view={view} ref={editor} onChange={adjust}
                        onReady={setReady} onError={failed} disabled={step !== "crop"} />
                    {!ready && <span role="status">Preparing photo…</span>}
                    {step === "caption" && <TextOverlay text={caption}/>}
                </div>
            </div>
            <div className="story-controls">
                <div className="story-steps" aria-hidden="true">
                    <span>{step === "caption" ? <Check /> : "1"} Crop</span>
                    <span data-current={step === "caption"}>2 Caption</span>
                </div>
                {step === "crop" ? <CropControls view={view} onChange={adjust} ratio={ratio}
                    ready={ready} onNext={() => setStep("caption")} /> : <>
                    <div className="story-line">
                        <label htmlFor="story-caption">Caption <small>(optional)</small></label>
                        <small id="story-count" data-invalid={tooLong} aria-live="polite">{words}/20 words</small>
                    </div>
                    <textarea id="story-caption" rows="3" maxLength={500} value={caption} placeholder="Write a caption…"
                        dir="auto" aria-invalid={tooLong} aria-describedby="story-count" disabled={locked}
                        onChange={event => { setCaption(event.target.value); setError(""); }} />
                    {tooLong && <p role="alert">Keep your caption to 20 words or fewer.</p>}
                    {error && <p role="alert">{error}</p>}
                    <p className="story-note"><UsersRound /> Connections only · 24 hours</p>
                    <button type="button" className="story-primary" onClick={publish} disabled={busy || tooLong || !ready}>
                        <Send /> {busy ? "Sharing…" : uncertain ? "Retry share" : "Share story"}
                    </button>
                </>}
            </div>
        </div>}
        {confirm && <DiscardDraft kind="story" uncertain={uncertain} onKeep={() => setConfirm(false)} onDiscard={onClose}/>}
    </PhotoDialog>;
}

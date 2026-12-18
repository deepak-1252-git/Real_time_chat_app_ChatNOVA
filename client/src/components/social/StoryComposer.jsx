import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, Check, Images, RotateCcw, Send, UsersRound, X, ZoomIn, ZoomOut } from "lucide-react";
import ImageCropper from "../media/ImageCropper";
import LiveCamera from "../media/LiveCamera";
import Modal from "../media/Modal";
import TextOverlay from "../media/TextOverlay";
import { validPhoto } from "../media/transfer";
import { shareStory } from "./shareStory";
import "../../styles/story-composer.css";

const ratio = [9, 16];
const initialView = { zoom: 1 };
const titles = { choose: "Create story", camera: "Camera", crop: "Crop photo", caption: "Your story" };

function StoryArt() {
    return <svg className="story-art" width="208" height="142" viewBox="0 0 208 142" aria-hidden="true">
        <ellipse cx="102" cy="76" rx="96" ry="62" fill="currentColor" opacity=".07"/>
        <g transform="rotate(-14 85 72)">
            <rect x="42" y="17" width="83" height="109" rx="13" fill="#69caa6"/>
            <path d="M42 90 76 53l49 46v15q0 12-13 12H55q-13 0-13-13Z" fill="#259574"/>
        </g>
        <g transform="rotate(9 119 69)">
            <rect x="76" y="11" width="87" height="115" rx="14" fill="#fff"/>
            <clipPath id="story-print"><rect x="82" y="17" width="75" height="103" rx="9"/></clipPath>
            <g clipPath="url(#story-print)">
                <path fill="#a8e6d3" d="M82 17h75v103H82z"/>
                <circle cx="132" cy="45" r="14" fill="#fff3bd"/>
                <path fill="#3fac85" d="M82 55Q106 60 157 108v12H82Z"/>
                <path fill="#0b694e" d="M82 114Q115 65 157 61v60H82Z"/>
                <path fill="#0e493a" d="M82 85Q121 85 157 120H82Z"/>
            </g>
        </g>
        <g fill="currentColor"><path d="M40 10q1 11 11 12-10 1-11 12-1-11-11-12 10-1 11-12Z"/>
            <circle cx="179" cy="57" r="3"/><circle cx="21" cy="83" r="2.5"/></g>
        <circle cx="156" cy="110" r="19" fill="#0c7757" stroke="#fff" strokeWidth="4"/>
        <path d="M149 110h14m-7-7v14" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
    </svg>;
}

export default function StoryComposer({ onClose, onPublished }) {
    const gallery = useRef(null), camera = useRef(null), editor = useRef(null);
    const request = useRef(null), draft = useRef({});
    const [step, setStep] = useState("choose");
    const [file, setFile] = useState(null);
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
    const title = useRef(null);

    useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
    useEffect(() => { title.current?.focus({ preventScroll: true }); }, [step]);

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

    return <Modal className="story-composer" label="Create story" onDismiss={dismiss}>
        <div className="story-shell" data-step={step}>
            <header>
                {step !== "choose" && <button className="story-icon" type="button" aria-label="Go back"
                    disabled={locked} onClick={back}><ArrowLeft /></button>}
                <h2 ref={title} tabIndex={-1}>{titles[step]}</h2>
                <button className="story-icon" type="button" aria-label="Close story editor" disabled={busy}
                    onClick={dismiss}><X /></button>
            </header>
            <input ref={gallery} type="file" hidden accept="image/jpeg,image/png" onChange={pick} aria-label="Story photo"/>
            <input ref={camera} type="file" hidden capture="environment" accept="image/*" onChange={pick} aria-label="Camera photo"/>
            {step === "choose" && <div className="story-choice">
                <StoryArt />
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
                    {step === "crop" ? <>
                        <div className="story-line">
                            <strong>Drag to reposition</strong>
                            <button type="button" className="story-reset" onClick={() => adjust(initialView)}>
                                <RotateCcw /> Reset
                            </button>
                        </div>
                        <div className="story-zoom">
                            <ZoomOut /><input type="range" min="1" max="4" step="0.01" aria-label="Zoom"
                                value={view.zoom} aria-valuetext={Math.round(view.zoom * 100) + "%"}
                                onChange={e => adjust({ ...view, zoom: Number(e.target.value) })} /><ZoomIn />
                        </div>
                        <p className="story-note">9:16 portrait</p>
                        <button type="button" disabled={!ready} className="story-primary" onClick={() => setStep("caption")}>
                            Next <ArrowRight />
                        </button>
                    </> : <>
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
        </div>
        {confirm && <Modal className="story-composer story-confirm" label="Discard story draft?" onDismiss={() => setConfirm(false)}>
            <div>
                <h3>Discard story draft?</h3>
                <p>{uncertain ? "Your story may already be shared. Closing won’t delete a published story." : "Your edits won’t be saved."}</p>
                <button type="button" className="story-primary" onClick={() => setConfirm(false)}>Keep editing</button>
                <button type="button" onClick={onClose}>Discard draft</button>
            </div>
        </Modal>}
    </Modal>;
}

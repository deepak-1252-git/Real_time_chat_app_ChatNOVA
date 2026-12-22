import { useEffect, useRef, useState } from "react";
import { Images, SwitchCamera, Zap, ZapOff } from "lucide-react";
import { clamp, fingers } from "./editGeometry";
import { useMediaAccess } from "../../hooks/useMediaAccess";
import MediaPermission from "./MediaPermission";

export default function LiveCamera(props) {
    const access = useMediaAccess(true, false);
    if (!access.ready) return <div className="story-choice">
        <MediaPermission access={access} purpose="take a photo"/>
        <button type="button" onClick={props.onGallery}>Choose from gallery</button>
    </div>;
    return <Camera {...props} />;
}

function Camera({ onPhoto, onError, onGallery }) {
    const video = useRef(null);
    const [facing, setFacing] = useState("environment");
    const [ready, setReady] = useState(false);
    const [capturing, setCapturing] = useState(false);
    const mounted = useRef(false);
    const points = useRef(new Map()), pinch = useRef(null);
    const [zoom, setZoom] = useState(1);
    const [torch, setTorch] = useState(false);
    const [canLight, setCanLight] = useState(false);
    const [focus, setFocus] = useState(null);
    const [notice, setNotice] = useState("");
    const timer = useRef(null);
    const track = () => video.current?.srcObject?.getVideoTracks()[0];
    function notify(text) {
        clearTimeout(timer.current);
        setNotice(text);
        timer.current = setTimeout(() => { setFocus(null); setNotice(""); }, 1700);
    }

    // Use the same cover crop for the live preview, focus coordinates and JPEG.
    function viewport(player) {
        const area = player.parentElement.getBoundingClientRect();
        const factor = Math.max(area.width / player.videoWidth, area.height / player.videoHeight) * zoom;
        const w = area.width / factor, h = area.height / factor;
        return { area, w, h, x: (player.videoWidth - w) / 2, y: (player.videoHeight - h) / 2 };
    }
    function down(e) {
        if (!ready || e.button !== 0 || points.current.size >= 2) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const start = fingers(points.current.values());
        pinch.current = { ...start, zoom, tapped: points.current.size === 1 };
    }
    function move(e) {
        if (!points.current.has(e.pointerId)) return;
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const start = pinch.current;
        if (points.current.size === 2 && start.distance) {
            const end = fingers(points.current.values());
            setZoom(clamp(start.zoom * end.distance / start.distance, 1, 5));
        } else if (Math.hypot(start.x - e.clientX, start.y - e.clientY) > 9) start.tapped = false;
    }
    async function up(e) {
        if (!points.current.delete(e.pointerId) || !pinch.current.tapped || e.type !== "pointerup") return;
        const player = video.current;
        const { area, w, h, x, y } = viewport(player);
        const px = (e.clientX - area.left) / area.width, py = (e.clientY - area.top) / area.height;
        const lens = track();
        if (!lens) return;
        const caps = lens.getCapabilities?.() || {};
        setFocus({ left: px * 100 + "%", top: py * 100 + "%" });
        if (!("pointsOfInterest" in caps || navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest)) {
            notify("Tap focus unavailable on this camera");
            return;
        }
        const point = { x: (x + px * w) / player.videoWidth, y: (y + py * h) / player.videoHeight };
        try {
            await lens.applyConstraints({ advanced: [{ pointsOfInterest: [point],
                ...(caps.focusMode?.includes("single-shot") && { focusMode: "single-shot" }) }] });
            notify("");
        } catch { notify("Using automatic focus"); }
    }
    async function toggleLight() {
        if (!canLight) { notify("Flash unavailable on this camera"); return; }
        const lens = track();
        try {
            await lens.applyConstraints({ advanced: [{ torch: !torch }] });
            if (lens === track()) setTorch(!torch);
        } catch { notify("Couldn’t switch the flash"); }
    }
    const failure = useRef(onError);
    useEffect(() => { failure.current = onError; }, [onError]);

    useEffect(() => {
        let stopped = false, stream;
        mounted.current = true;
        const player = video.current;
        const stop = () => {
            stopped = true;
            stream?.getTracks().forEach(track => track.stop());
            if (player.srcObject === stream) player.srcObject = null;
        };
        function interrupted() {
            if (stopped) return;
            stop();
            failure.current("Camera paused. Open it again or choose a photo from your gallery.");
        }
        const hide = () => { if (document.hidden) interrupted(); };
        document.addEventListener("visibilitychange", hide);
        window.addEventListener("pagehide", interrupted);
        async function connect() {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false,
                video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
            if (stopped) return stop();
            stream.getVideoTracks()[0].onended = interrupted;
            player.srcObject = stream;
            await player.play();
            if (!stopped) {
                setCanLight(Boolean(stream.getVideoTracks()[0].getCapabilities?.().torch));
                setReady(true);
            }
        }
        connect().catch(err => {
            if (stopped) return;
            stop();
            failure.current(err.name === "NotAllowedError" ? "Camera access is off. Allow it in your browser or choose from gallery."
                : "Camera unavailable. Try again or choose from gallery.");
        });
        return () => {
            mounted.current = false;
            clearTimeout(timer.current);
            document.removeEventListener("visibilitychange", hide);
            window.removeEventListener("pagehide", interrupted);
            stop();
        };
    }, [facing]);

    async function capture() {
        if (capturing || !ready) return;
        setCapturing(true);
        try {
            const player = video.current;
            const frame = document.createElement("canvas");
            const { x, y, w, h } = viewport(player);
            const scale = Math.min(1, 2560 / Math.max(w, h));
            frame.width = Math.max(1, Math.round(w * scale));
            frame.height = Math.max(1, Math.round(h * scale));
            frame.getContext("2d").drawImage(player, x, y, w, h, 0, 0, frame.width, frame.height);
            const photo = await new Promise(resolve => frame.toBlob(resolve, "image/jpeg", 0.94));
            if (!photo) throw new Error();
            if (mounted.current) onPhoto(photo);
        } catch {
            if (mounted.current) onError("Could not take a photo. Try again or use your gallery.");
        }
    }
    return <div className="story-camera">
        <div className="story-stage-frame">
            <video ref={video} autoPlay playsInline muted aria-label="Camera preview"
                style={{ transform: "scale(" + zoom + ")" }}/>
            <div className="lens-gestures" onPointerDown={down} onPointerMove={move} onPointerUp={up}
                onPointerCancel={up} onLostPointerCapture={up}>
                {focus && <i style={focus}/>}
            </div>
            {!ready && <span className="camera-opening" role="status">Starting camera…</span>}
            {notice && <span className="camera-tip" role="status">{notice}</span>}
            <button type="button" disabled={!ready} className="camera-flash" aria-label="Flash"
                aria-pressed={torch} onClick={toggleLight}>{torch ? <Zap/> : <ZapOff/>}</button>
            <button type="button" className="camera-zoom" aria-label="Change zoom" onClick={() => setZoom(zoom > 1 ? 1 : 2)}>
                {Number(zoom.toFixed(1))}×
            </button>
        </div>
        <div className="story-camera-actions">
            <button type="button" aria-label="Choose from gallery" onClick={onGallery} disabled={capturing}><Images /></button>
            <button type="button" aria-label="Take photo" onClick={capture} disabled={!ready || capturing} />
            <button type="button" aria-label="Switch camera" disabled={!ready || capturing} onClick={() => {
                setReady(false);
                points.current.clear();
                setZoom(1); setTorch(false); setCanLight(false); setFocus(null); setNotice("");
                setFacing(facing === "user" ? "environment" : "user");
            }}><SwitchCamera /></button>
        </div>
    </div>;
}

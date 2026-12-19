import { useEffect, useRef, useState } from "react";
import { Images, SwitchCamera } from "lucide-react";

export default function LiveCamera({ onPhoto, onError, onGallery }) {
    const video = useRef(null);
    const [facing, setFacing] = useState("environment");
    const [ready, setReady] = useState(false);
    const [capturing, setCapturing] = useState(false);
    const mounted = useRef(false);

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
            onError("Camera paused. Open it again or choose a photo from your gallery.");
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
            if (!stopped) setReady(true);
        }
        connect().catch(err => {
            if (stopped) return;
            stop();
            onError(err.name === "NotAllowedError" ? "Camera access is off. Allow it in your browser or choose from gallery."
                : "Camera unavailable. Try again or choose from gallery.");
        });
        return () => {
            mounted.current = false;
            document.removeEventListener("visibilitychange", hide);
            window.removeEventListener("pagehide", interrupted);
            stop();
        };
    }, [facing, onError]);

    async function capture() {
        if (capturing || !ready) return;
        setCapturing(true);
        try {
            const player = video.current;
            const frame = document.createElement("canvas");
            const scale = Math.min(1, 2560 / Math.max(player.videoWidth, player.videoHeight));
            frame.width = Math.round(player.videoWidth * scale);
            frame.height = Math.round(player.videoHeight * scale);
            frame.getContext("2d").drawImage(player, 0, 0, frame.width, frame.height);
            const photo = await new Promise(resolve => frame.toBlob(resolve, "image/jpeg", 0.94));
            if (!photo) throw new Error();
            if (mounted.current) onPhoto(photo);
        } catch {
            if (mounted.current) onError("Could not take a photo. Try again or use your gallery.");
        }
    }
    return <div className="story-camera">
        <div className="story-stage-frame">
            <video ref={video} autoPlay playsInline muted aria-label="Camera preview" />
            {!ready && <span role="status">Starting camera…</span>}
        </div>
        <div className="story-camera-actions">
            <button type="button" aria-label="Choose from gallery" onClick={onGallery} disabled={capturing}><Images /></button>
            <button type="button" aria-label="Take photo" onClick={capture} disabled={!ready || capturing} />
            <button type="button" aria-label="Switch camera" disabled={!ready || capturing} onClick={() => {
                setReady(false);
                setFacing(facing === "user" ? "environment" : "user");
            }}><SwitchCamera /></button>
        </div>
    </div>;
}

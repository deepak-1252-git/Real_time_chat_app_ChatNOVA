import { useEffect, useEffectEvent, useRef, useState } from "react";
import { videoConstraints, frameRect } from "./cameraFrames";

// Mounting the live view after a user action is the only way to start capture.
export default function useViewfinder(facing, onError, active = true) {
    const video = useRef(null);
    const [size, setSize] = useState(null);
    const fail = useEffectEvent(onError);
    useEffect(() => {
        if (!active) { setSize(null); return; }
        let stopped = false, stream, upgrade;
        const player = video.current;
        const stop = () => {
            stopped = true;
            clearTimeout(upgrade);
            stream?.getTracks().forEach(track => track.stop());
            if (player.srcObject === stream) player.srcObject = null;
        };
        function interrupted() {
            if (stopped) return;
            stop();
            fail("Camera paused. Open it again or choose from gallery.");
        }
        const hide = () => { if (document.hidden) interrupted(); };
        function measure() {
            if (!stopped && player.videoWidth && player.videoHeight) {
                setSize({ width: player.videoWidth, height: player.videoHeight, facing });
            }
        }
        async function start() {
            // Let a cancelled mount settle before asking for a hardware handle.
            await Promise.resolve();
            if (stopped) return;
            if (document.hidden) return interrupted();
            stream = await navigator.mediaDevices.getUserMedia(videoConstraints(facing));
            if (stopped) return stop();
            const track = stream.getVideoTracks()[0];
            track.onended = interrupted;
            player.srcObject = stream;
            await player.play();
            if (stopped) return;
            measure();
            player.addEventListener("resize", measure);
            // Show the first frame before asking for more pixels. A landscape
            // sensor loses most of its width inside a portrait crop.
            upgrade = setTimeout(async () => {
                if (stopped || !track.applyConstraints ||
                    frameRect(player.videoWidth, player.videoHeight, 9 / 16).w >= 720) return;
                try {
                    await track.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 } });
                } catch { /* Keep the working preview on fixed-resolution cameras. */ }
            }, 400);
        }
        document.addEventListener("visibilitychange", hide);
        window.addEventListener("pagehide", interrupted);
        window.addEventListener("chatnova-pause", interrupted);
        start().catch(error => {
            if (stopped) return;
            stop();
            fail(error.name === "NotAllowedError" ? "Camera access is off. Allow it in settings or choose from gallery."
                : "Camera unavailable. Try again or choose from gallery.");
        });
        return () => {
            stop();
            player.removeEventListener("resize", measure);
            document.removeEventListener("visibilitychange", hide);
            window.removeEventListener("pagehide", interrupted);
            window.removeEventListener("chatnova-pause", interrupted);
        };
    }, [facing, active]);
    return { video, size: active && size?.facing === facing ? size : null };
}

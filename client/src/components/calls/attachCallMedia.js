// The video elements are silent. A single audio element owns remote audio,
// including while the tiles are swapped or Android changes window size.
export function attachCallMedia(player, stream, kind, { onFrame, onBlocked }) {
    const video = kind === "video";
    const events = new AbortController();
    const { signal } = events;
    let frame, recovery, lastRecovery = -Infinity, attempt = 0;
    const live = () => !signal.aborted && player.srcObject === stream;
    const tracks = () => stream.getTracks().filter(t => t.kind === kind && t.readyState === "live");
    function showFrame() {
        if (live() && player.videoWidth && player.readyState >= 2 && tracks().some(t => !t.muted)) {
            onFrame(true);
        }
    }
    function waitForFrame() {
        if (!video || !player.requestVideoFrameCallback) return;
        if (frame != null) player.cancelVideoFrameCallback(frame);
        frame = player.requestVideoFrameCallback(() => {
            frame = null;
            showFrame();
        });
    }
    function restore() {
        if (!live() || video || !tracks().length) return;
        if (!player.paused && !player.muted && !player.error) return;
        clearTimeout(recovery);
        // A WebView may interrupt playback when the output route changes.
        // Bound automatic retries and always leave a user-gesture fallback.
        if (Date.now() - lastRecovery < 1500) { onBlocked(true); return; }
        recovery = setTimeout(() => {
            if (!live() || (!player.paused && !player.muted && !player.error)) return;
            lastRecovery = Date.now();
            play();
        }, 200);
    }
    async function play() {
        if (!live() || !tracks().length) return;
        const current = ++attempt;
        if (!video) {
            player.muted = false;
            player.volume = 1;
        }
        waitForFrame();
        try {
            await player.play();
            if (live() && attempt === current) onBlocked(false);
        } catch (error) {
            if (!live() || current !== attempt) return;
            if (error.name !== "AbortError" || !video) onBlocked(true);
            if (!video && error.name === "AbortError") restore();
        }
    }
    function attach(track) {
        if (track.kind !== kind) return;
        track.addEventListener("unmute", play, { signal });
        if (video) {
            const hide = () => { if (live()) onFrame(false); };
            track.addEventListener("mute", hide, { signal });
            track.addEventListener("ended", hide, { signal });
        }
    }
    player.muted = video;
    if (!video) {
        player.addEventListener("pause", restore, { signal });
        player.addEventListener("playing", () => { if (live()) onBlocked(false); }, { signal });
        player.addEventListener("error", () => { if (live()) onBlocked(true); }, { signal });
        if (typeof window !== "undefined") {
            window.addEventListener("chatnova-resume", restore, { signal });
            window.addEventListener("pageshow", restore, { signal });
            document.addEventListener("visibilitychange", () => { if (!document.hidden) restore(); }, { signal });
            navigator.mediaDevices?.addEventListener?.("devicechange", restore, { signal });
        }
    }
    if (video && !player.requestVideoFrameCallback) {
        for (const event of ["loadeddata", "playing", "timeupdate"]) {
            player.addEventListener(event, showFrame, { signal });
        }
    }
    stream.getTracks().forEach(attach);
    stream.addEventListener("addtrack", ({ track }) => {
        if (track.kind === kind) { attach(track); play(); }
    }, { signal });
    player.srcObject = stream;
    play();
    return {
        play,
        detach() {
            events.abort();
            clearTimeout(recovery);
            if (frame != null) player.cancelVideoFrameCallback(frame);
            if (player.srcObject === stream) player.srcObject = null;
        }
    };
}

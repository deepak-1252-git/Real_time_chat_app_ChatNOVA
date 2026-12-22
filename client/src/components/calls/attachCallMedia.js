// The video elements are silent. A single audio element owns remote audio,
// including while the tiles are swapped or Android changes window size.
export function attachCallMedia(player, stream, kind, { onFrame, onBlocked }) {
    const video = kind === "video";
    const events = new AbortController();
    const { signal } = events;
    let frame, attempt = 0;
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
    async function play() {
        if (!live() || !tracks().length) return;
        const current = ++attempt;
        waitForFrame();
        try {
            await player.play();
            if (live() && attempt === current) onBlocked(false);
        } catch (error) {
            if (live() && current === attempt && error.name !== "AbortError") onBlocked(true);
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
            if (frame != null) player.cancelVideoFrameCallback(frame);
            if (player.srcObject === stream) player.srcObject = null;
        }
    };
}

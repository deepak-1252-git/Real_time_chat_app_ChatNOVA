export const modes = ["post", "story", "chat"];
export const aspectFor = mode => mode === "story" ? 9 / 16 : 4 / 5;

// A trio has one full-width cell above two half-width cells.
export function cellAspectFor(mode, count, index) {
    return aspectFor(mode) * (count === 2 || (count === 3 && index === 0) ? 2 : 1);
}

export function videoConstraints(facing) {
    return { audio: false, video: {
        facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }
    } };
}

// Match the exact center crop used by object-fit: cover, including digital zoom.
export function frameRect(width, height, aspect, zoom = 1) {
    const w = Math.min(width, height * aspect) / zoom, h = w / aspect;
    return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

export function captureCell(player, aspect, zoom) {
    const { x, y, w, h } = frameRect(player.videoWidth, player.videoHeight, aspect, zoom);
    if (player.readyState < 2 || !w || !h) throw new Error("No frame");
    const scale = Math.min(1, 2160 / Math.max(w, h));
    const frame = document.createElement("canvas");
    frame.width = Math.max(1, Math.round(w * scale));
    frame.height = Math.max(1, Math.round(h * scale));
    frame.getContext("2d", { alpha: false }).drawImage(player, x, y, w, h, 0, 0, frame.width, frame.height);
    return frame;
}

// Keep unfiltered frames local until the final edit. No extra JPEG round trip per cell.
export async function combineFrames(frames, mode) {
    if (frames.length < 1 || frames.length > 4) throw Error("Incomplete layout");
    // Single shots keep the visible camera frame until the destination editor.
    if (frames.length === 1) return encodeFrame(frames[0]);
    const cols = frames.length >= 3 ? 2 : 1;
    const rows = 2;
    const aspect = aspectFor(mode);
    const trio = frames.length === 3;
    const width = Math.min(1440, ...frames.map((cell, i) =>
        Math.min(cell.width * (trio && i === 0 ? 1 : cols), cell.height * rows * aspect)));
    const target = document.createElement("canvas");
    const unit = Math.max(1, Math.floor(width / (mode === "story" ? 9 : 4) / cols) * cols);
    target.width = unit * (mode === "story" ? 9 : 4);
    target.height = unit * (mode === "story" ? 16 : 5);
    const ctx = target.getContext("2d", { alpha: false });
    ctx.imageSmoothingQuality = "high";
    const w = target.width / cols, h = target.height / rows;
    frames.forEach((cell, i) => {
        if (trio && i === 0) ctx.drawImage(cell, 0, 0, target.width, h);
        else {
            const slot = trio ? i + 1 : i;
            ctx.drawImage(cell, slot % cols * w, Math.floor(slot / cols) * h, w, h);
        }
    });
    return encodeFrame(target);
}

async function encodeFrame(target) {
    const photo = await new Promise(resolve => target.toBlob(resolve, "image/jpeg", .95));
    if (!photo) throw new Error("Capture failed");
    return photo;
}

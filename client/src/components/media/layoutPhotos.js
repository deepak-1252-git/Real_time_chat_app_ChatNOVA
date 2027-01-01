import { frameRect } from "./cameraFrames.js";
import { thumbnail } from "./photoFilters.js";
import { checkDimensions } from "./photoLimits.js";

async function openPhoto(file) {
    if (!file?.size || file.size > 10_000_000 || !["image/jpeg", "image/png"].includes(file.type))
        throw Error("Choose JPEG or PNG photos up to 10 MB each.");
    checkDimensions(await file.arrayBuffer());
    return createImageBitmap(file, { imageOrientation: "from-image" });
}

export async function previewPhoto(file) {
    const image = await openPhoto(file);
    try { return { file, thumb: thumbnail(image) }; }
    finally { image.close(); }
}

// Only hold one decoded original at a time. Cells remain unfiltered until export.
export async function galleryCell(file, aspect) {
    const image = await openPhoto(file);
    try {
        const { x, y, w, h } = frameRect(image.width, image.height, aspect);
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1800 / Math.max(w, h));
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx.imageSmoothingQuality = "high";
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally { image.close(); }
}

import { drawFiltered } from "./photoFilters.js";

// Give a post or story at least 720 usable pixels across when possible.
// Avatars only export at 512. Tiny originals remain pannable at 1x.
export function cropQuality(image, ratio) {
    const width = Math.min(image.width, image.height * ratio[0] / ratio[1]);
    const floor = ratio[0] === 1 ? 512 : 720;
    return { width, low: width < floor, maxZoom: Math.max(1, Math.min(6, Math.floor(width * 100 / floor) / 100)) };
}

export function boundedZoom(image, ratio, value) {
    return Math.min(cropQuality(image, ratio).maxZoom, Math.max(1, Number.isFinite(value) ? value : 1));
}

// Centers live in the original image coordinate system. This keeps a crop stable
// when the device rotates or the preview panel changes size.
export function cropRect(image, ratio, view) {
    const aspect = ratio[0] / ratio[1];
    const width = Math.min(image.width, image.height * aspect) / boundedZoom(image, ratio, view.zoom);
    const height = width / aspect;
    const x = Math.max(0, Math.min(image.width - width, (view.cx ?? image.width / 2) - width / 2));
    const y = Math.max(0, Math.min(image.height - height, (view.cy ?? image.height / 2) - height / 2));
    return { x, y, width, height };
}

export function moveCrop(image, ratio, view, dx, dy) {
    const rect = cropRect(image, ratio, view);
    const moved = cropRect(image, ratio, { zoom: view.zoom,
        cx: rect.x + (0.5 - dx) * rect.width, cy: rect.y + (0.5 - dy) * rect.height });
    return { zoom: boundedZoom(image, ratio, view.zoom), cx: moved.x + moved.width / 2, cy: moved.y + moved.height / 2 };
}

export function drawCrop(canvas, image, ratio, view, limit, paint, filter = "Normal") {
    const rect = cropRect(image, ratio, view);
    const scale = Math.max(1, Math.floor(Math.min(rect.width / ratio[0], limit / Math.max(...ratio))));
    const width = ratio[0] * scale, height = ratio[1] * scale;
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    drawFiltered(context, filter, image, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height);
    paint?.(context, width, height);
}

import { android } from "../../android/bridge";
import { registerPlugin } from "@capacitor/core";

export const sharedMedia = registerPlugin("SharedMedia");
export const formats = "image/png,image/webp,image/jpeg,image/gif";

export function sharedBlob({ data, type }) {
    if (!data) return null;
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
    return new Blob([bytes], { type });
}

export async function pasteSticker() {
    if (android) return sharedBlob(await sharedMedia.pasteSticker());
    if (!navigator.clipboard?.read) throw Error("Paste an image into the message box.");
    for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(value => formats.split(",").includes(value));
        if (type) return item.getType(type);
    }
    throw Error("Copy an image first, then tap Paste.");
}

export async function stickerBlob(file) {
    if (!file?.size || file.size > 10_000_000 || !formats.split(",").includes(file.type))
        throw Error("Choose a PNG, WebP, GIF or JPEG up to 10 MB.");
    // Draw a single frame without flattening the transparent background.
    const image = await createImageBitmap(file);
    try {
        const { width, height } = image;
        if (!width || !height || width * height > 25_000_000) throw Error("Choose a smaller sticker.");
        const scale = Math.min(1, 512 / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return await new Promise((resolve, reject) => canvas.toBlob(blob =>
            blob ? resolve(blob) : reject(Error("Could not create sticker.")), "image/png"));
    } finally { image.close(); }
}

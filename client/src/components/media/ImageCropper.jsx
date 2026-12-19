import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { checkDimensions } from "./photoLimits";
import { drawCrop, moveCrop } from "./cropGeometry";
import { validPhoto } from "./transfer";

const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export default function ImageCropper({ file, ratio, view, onChange, onReady, onError, disabled, paint, previewLabel = "Story preview", ref }) {
    const canvas = useRef(null);
    const drag = useRef(null);
    const [image, setImage] = useState(null);
    useEffect(() => {
        let active = true, source;
        async function load() {
            checkDimensions(await file.arrayBuffer());
            if (!active) return;
            source = await createImageBitmap(file, { imageOrientation: "from-image" });
            if (!active) return source.close();
            if (!source.width || !source.height || source.width * source.height > 25_000_000) {
                throw new Error("Invalid dimensions");
            }
            setImage(source);
        }
        load().catch(err => {
            if (active) onError(err.status ? err.message : "Could not open this image. Try another JPEG or PNG.");
        });
        return () => { active = false; source?.close(); };
    }, [file, onError]);

    useLayoutEffect(() => {
        if (!image) return;
        const frame = requestAnimationFrame(() => {
            try {
                drawCrop(canvas.current, image, ratio, view, 960, paint);
                onReady(true);
            } catch { onError("Could not display this image. Choose another photo."); }
        });
        return () => cancelAnimationFrame(frame);
    }, [image, ratio, view, paint, onReady, onError]);

    useImperativeHandle(ref, () => ({
        async exportPhoto() {
            if (!image) throw new Error("Wait for the photo to load.");
            const target = document.createElement("canvas");
            drawCrop(target, image, ratio, view, 1920, paint);
            const blob = await new Promise(resolve => target.toBlob(resolve, "image/jpeg", 0.88));
            if (!validPhoto(blob)) throw new Error("Could not prepare this photo. Try a smaller image.");
            return blob;
        }
    }), [image, ratio, view, paint]);

    function begin(event) {
        if (!image || disabled || !event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { view, x: event.clientX, y: event.clientY, id: event.pointerId };
    }
    function move(event) {
        const start = drag.current;
        if (disabled || start?.id !== event.pointerId) return;
        const box = event.currentTarget.getBoundingClientRect();
        onChange(moveCrop(image, ratio, start.view, (event.clientX - start.x) / box.width, (event.clientY - start.y) / box.height));
    }
    function pan(event) {
        const step = arrows[event.key];
        if (!step || disabled || !image) return;
        event.preventDefault();
        onChange(moveCrop(image, ratio, view, step[0] / 20, step[1] / 20));
    }

    return <canvas ref={canvas} aria-label={disabled ? previewLabel : "Drag photo or use arrow keys to position it"}
        tabIndex={disabled ? -1 : 0} data-editable={!disabled}
        onPointerDown={begin} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={pan} />;
}

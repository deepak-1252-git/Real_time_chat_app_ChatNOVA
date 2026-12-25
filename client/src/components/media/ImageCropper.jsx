import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { checkDimensions } from "./photoLimits";
import { thumbnail } from "./photoFilters";
import { cropQuality, drawCrop } from "./cropGeometry";
import { fingers, transformCrop, transformText } from "./editGeometry";
import { validPhoto } from "./transfer";

const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export default function ImageCropper({ file, ratio, view, onChange, onReady, onError, disabled, paint, filter, onSource, tool, overlay, onText, onDraw, ref }) {
    const canvas = useRef(null);
    const drag = useRef(null);
    const pointers = useRef(new Map());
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
            if (onSource) onSource({ ...cropQuality(source, ratio), sample: thumbnail(source) });
            setImage(source);
        }
        load().catch(err => {
            if (active) onError(err.status ? err.message : "Could not open this image. Try another JPEG or PNG.");
        });
        return () => { active = false; source?.close(); };
    }, [file, onError, onSource, ratio]);

    useLayoutEffect(() => {
        if (!image) return;
        const frame = requestAnimationFrame(() => {
            try {
                drawCrop(canvas.current, image, ratio, view, 1080, paint, filter);
                onReady(true);
            } catch { onError("Could not display this image. Choose another photo."); }
        });
        return () => cancelAnimationFrame(frame);
    }, [image, ratio, view, paint, filter, onReady, onError]);

    useImperativeHandle(ref, () => ({
        async exportPhoto() {
            if (!image) throw new Error("Wait for the photo to load.");
            const target = document.createElement("canvas");
            drawCrop(target, image, ratio, view, ratio[0] === 1 ? 512 : ratio[0] === 4 ? 1350 : 1080 * 16 / 9, paint, filter);
            const blob = await new Promise(resolve => target.toBlob(resolve, "image/jpeg", ratio[0] === 9 ? 0.8 : 0.92));
            if (!validPhoto(blob)) throw new Error("Could not prepare this photo. Try a smaller image.");
            return blob;
        }
    }), [image, ratio, view, paint, filter]);

    function point(event) {
        const box = canvas.current.getBoundingClientRect();
        return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.width };
    }
    function anchor() {
        drag.current = pointers.current.size ? {
            start: fingers(pointers.current.values()), view, overlay
        } : null;
    }
    function begin(event) {
        if (!image || disabled || event.button !== 0 || pointers.current.size >= 2) return;
        if (tool === "draw" && pointers.current.size) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const p = point(event);
        pointers.current.set(event.pointerId, p);
        anchor();
        if (tool === "draw") onDraw(p, true);
    }
    function adjust(start, end, origin = { view, overlay }) {
        if (tool === "text") onText(transformText(origin.overlay, start, end, ratio[1] / ratio[0]));
        if (tool === "crop") onChange(transformCrop(image, ratio, origin.view, start, end));
    }
    function move(event) {
        if (disabled || !pointers.current.has(event.pointerId)) return;
        const p = point(event);
        pointers.current.set(event.pointerId, p);
        if (tool === "draw") onDraw(p, false);
        else adjust(drag.current.start, fingers(pointers.current.values()), drag.current);
    }
    function finish(event) {
        if (pointers.current.delete(event.pointerId)) anchor();
    }
    function pan(event) {
        if (disabled || !image || tool === "draw") return;
        const step = arrows[event.key];
        const center = { x: .5, y: ratio[1] / (ratio[0] * 2), distance: 1, angle: 0 };
        if (step) adjust(center, { ...center, x: center.x + step[0] / 25, y: center.y + step[1] / 25 });
        else if (["+", "=", "-"].includes(event.key)) adjust(center, { ...center, distance: event.key === "-" ? .9 : 1.1 });
        else if (tool === "text" && ["[", "]"].includes(event.key)) adjust(center, { ...center, angle: event.key === "[" ? -.1 : .1 });
        else return;
        event.preventDefault();
    }
    function wheel(event) {
        if (disabled || !image || tool === "draw") return;
        const center = { ...point(event), distance: 1, angle: 0 };
        adjust(center, { ...center, distance: Math.exp(-event.deltaY * .002) });
    }

    return <canvas ref={canvas} aria-label={tool === "draw" ? "Draw on photo" : tool === "text" ?
        "Drag or pinch to position the caption" : "Drag or pinch to crop the photo"}
        tabIndex={disabled ? -1 : 0} data-format={ratio[0]} data-editable={!disabled} style={{ aspectRatio: ratio.join("/") }}
        onPointerDown={begin} onPointerMove={move} onPointerCancel={finish} onPointerUp={finish}
        onLostPointerCapture={finish} onKeyDown={pan} onWheel={wheel}/>;
}

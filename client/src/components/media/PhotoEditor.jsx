import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { checkDimensions } from "./photoLimits";
import { drawFiltered, thumbnail } from "./photoFilters";
import FilterStrip from "./FilterStrip";
import { Crop } from "lucide-react";
import "../../styles/photo-editor.css";

const ratios = [["Original", 0], ["Square", 1], ["Portrait", 4 / 5], ["Wide", 16 / 9]];
const problem = message => Object.assign(new Error(message), { status: 422 });

// Decode once, honor EXIF orientation, then export only the pixels in the preview.
export default function PhotoEditor({ file, ref, disabled, onEdit, initialFilter = "Normal" }) {
    const canvas = useRef(null);
    const [source, setSource] = useState(null);
    const [filter, setFilter] = useState(initialFilter);
    const [ratio, setRatio] = useState(0);
    const [position, setPosition] = useState(50);
    const [error, setError] = useState("");
    const ready = source?.file === file;
    useEffect(() => {
        let stopped = false, bitmap;
        setError(""); setRatio(0); setPosition(50);
        file.arrayBuffer().then(buffer => {
            if (stopped) return null;
            checkDimensions(buffer);
            return createImageBitmap(file, { imageOrientation: "from-image" });
        }).then(image => {
            if (!image) return;
            if (stopped) { image.close(); return; }
            bitmap = image;
            if (!image.width || !image.height || image.width * image.height > 25_000_000) {
                throw problem("Choose a photo up to 25 megapixels.");
            }
            setSource({ file, image, sample: thumbnail(image) });
        }).catch(err => { if (!stopped) setError(err.status ? err.message : "Choose a valid JPEG or PNG."); });
        return () => { stopped = true; bitmap?.close(); };
    }, [file]);

    useLayoutEffect(() => {
        if (!ready) return;
        const target = canvas.current;
        const { image } = source;
        const width = ratio ? Math.min(image.width, image.height * ratio) : image.width;
        const height = ratio ? Math.min(image.height, image.width / ratio) : image.height;
        const scale = Math.min(1, 2048 / Math.max(width, height));
        target.width = Math.max(1, Math.round(width * scale));
        target.height = Math.max(1, Math.round(height * scale));
        const ctx = target.getContext("2d", { alpha: false });
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.imageSmoothingQuality = "high";
        drawFiltered(ctx, filter, image, (image.width - width) * position / 100, (image.height - height) * position / 100,
            width, height, 0, 0, target.width, target.height);
    }, [source, ready, ratio, position, filter]);

    useImperativeHandle(ref, () => ({
        async exportPhoto() {
            if (!ready || error) throw problem(error || "Wait for the preview to load.");
            const blob = await new Promise(resolve => canvas.current.toBlob(resolve, "image/jpeg", 0.86));
            if (!blob || blob.size > 10_000_000) throw problem("Choose a smaller photo.");
            return blob;
        }
    }), [ready, error]);
    return <div className="media-editor">
        {error ? <p role="alert">{error}</p> : !ready ? <p role="status">Preparing preview…</p> : <>
            <canvas ref={canvas} role="img" aria-label="Cropped photo preview"/>
            <FilterStrip sample={source.sample} selected={filter} disabled={disabled}
                onSelect={value => { setFilter(value); onEdit?.(); }}/>
            <div role="group" aria-label="Crop photo">
                <Crop aria-hidden="true" size={16}/>
                {ratios.map(([label, value]) => <button key={label} type="button" disabled={disabled}
                    aria-pressed={ratio === value} onClick={() => { setRatio(value); setPosition(50); onEdit?.(); }}>{label}</button>)}
            </div>
            {ratio > 0 && <label>Crop position<input type="range" disabled={disabled} min="0" max="100" value={position}
                onChange={e => { setPosition(Number(e.target.value)); onEdit?.(); }}/></label>}
        </>}
    </div>;
}

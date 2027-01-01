import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Check, Grid2X2, Images, ImagePlus, Pencil, Settings, SwitchCamera, Type, Undo2, WandSparkles, X, Zap, ZapOff } from "lucide-react";
import { clamp, fingers } from "./editGeometry";
import { useMediaAccess } from "../../hooks/useMediaAccess";
import MediaPermission from "./MediaPermission";
import { galleryCell, previewPhoto } from "./layoutPhotos";
import { aspectFor, cellAspectFor, captureCell, combineFrames, frameRect, modes } from "./cameraFrames";
import { filterCSS, thumbnail } from "./photoFilters";
import FilterStrip from "./FilterStrip";
import useViewfinder from "./useViewfinder";
import "../../styles/viewfinder.css";

const layouts = ["", "Single", "Split", "Trio", "Grid"];

function Cell({ frame }) {
    const node = useRef(null);
    useLayoutEffect(() => {
        const box = node.current;
        box.replaceChildren(frame);
        return () => box.replaceChildren();
    }, [frame]);
    return <span ref={node} aria-hidden="true"/>;
}

function Countdown({ seconds, onFinish }) {
    const [value, setValue] = useState(seconds);
    const finish = useEffectEvent(onFinish);
    useEffect(() => {
        const timer = setTimeout(() => value === 1 ? finish() : setValue(value - 1), 1000);
        return () => clearTimeout(timer);
    }, [value]);
    return <span className="lens-count" role="status">{value}</span>;
}

export default function LiveCamera({ onPhoto, onClose, mode = "chat", onMode, initialSelection,
    initialFilter = "Normal", galleryThumb }) {
    const [facing, setFacing] = useState("environment");
    const access = useMediaAccess(true, false);
    const gallery = useRef(null), purpose = useRef("layout");
    const [picking, setPicking] = useState(!!initialSelection?.length);
    const [photos, setPhotos] = useState([]);
    const [cameraError, setCameraError] = useState("");
    const [problem, setProblem] = useState("");
    const [filter, setFilter] = useState(initialFilter);
    const [sample, setSample] = useState("");
    const [torch, setTorch] = useState(false);
    const [grid, setGrid] = useState(false);
    const [delay, setDelay] = useState(0);
    const [counting, setCounting] = useState(false);
    const [panel, setPanel] = useState("");
    const [layout, setLayout] = useState(1);
    const [frames, setFrames] = useState([]);
    const [saving, setSaving] = useState(false);
    const [focus, setFocus] = useState(null);
    const [notice, setNotice] = useState("");
    const timer = useRef(null);
    const points = useRef(new Map()), pinch = useRef(null);
    const [magnification, setZoom] = useState(1);
    const complete = frames.length === layout;
    const active = !picking && !complete && access.ready && !cameraError;
    const { video, size } = useViewfinder(facing, message => {
        setCounting(false);
        setCameraError(message);
    }, active);
    const aspect = aspectFor(mode);
    const cellAspect = cellAspectFor(mode, layout, frames.length);
    const available = size ? frameRect(size.width, size.height, cellAspect).w : 0;
    const limit = clamp(Math.floor(available / 36) / 10, 1, 4);
    const zoom = Math.min(limit, magnification);
    const busy = saving || counting || picking;
    const track = () => video.current?.srcObject?.getVideoTracks()[0];
    const finalCell = frames.length + 1 === layout;
    useEffect(() => () => clearTimeout(timer.current), []);

    function notify(text) {
        clearTimeout(timer.current);
        setNotice(text);
        timer.current = setTimeout(() => { setFocus(null); setNotice(""); }, 1800);
    }
    function togglePanel(name) {
        if (name === "filters" && panel !== name) setSample(thumbnail(complete ? frames[0] : video.current));
        setPanel(panel === name ? "" : name);
    }
    function down(e) {
        if (panel) { setPanel(""); return; }
        if (!size || busy || e.button !== 0 || points.current.size >= 2) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        pinch.current = { ...fingers(points.current.values()), zoom, tapped: points.current.size === 1 };
    }
    function move(e) {
        if (!points.current.has(e.pointerId)) return;
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const start = pinch.current;
        if (points.current.size === 2 && start.distance) {
            const end = fingers(points.current.values());
            setZoom(clamp(start.zoom * end.distance / start.distance, 1, limit));
        } else if (Math.hypot(start.x - e.clientX, start.y - e.clientY) > 9) start.tapped = false;
    }
    async function up(e) {
        if (!points.current.delete(e.pointerId) || !pinch.current.tapped || e.type !== "pointerup") return;
        const player = video.current, lens = track();
        if (!lens) return;
        const area = e.currentTarget.getBoundingClientRect();
        const { w, h, x, y } = frameRect(player.videoWidth, player.videoHeight, area.width / area.height, zoom);
        const px = clamp((e.clientX - area.left) / area.width, 0, 1);
        const py = clamp((e.clientY - area.top) / area.height, 0, 1);
        const caps = lens.getCapabilities?.() || {};
        setFocus({ left: px * 100 + "%", top: py * 100 + "%" });
        if (!("pointsOfInterest" in caps || navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest)) {
            notify("Using automatic focus"); return;
        }
        const point = { x: (x + px * w) / player.videoWidth, y: (y + py * h) / player.videoHeight };
        try {
            await lens.applyConstraints({ advanced: [{ pointsOfInterest: [point],
                ...(caps.focusMode?.includes("single-shot") && { focusMode: "single-shot" }) }] });
            if (lens === track()) notify("");
        } catch { if (lens === track()) notify("Using automatic focus"); }
    }
    async function toggleLight() {
        const lens = track();
        if (!lens?.getCapabilities?.().torch) { notify("Flash unavailable on this camera"); return; }
        try {
            await lens.applyConstraints({ advanced: [{ torch: !torch }] });
            if (lens === track()) setTorch(!torch);
        } catch { if (lens === track()) notify("Couldn’t switch flash"); }
    }

    // Opening Android's system picker pauses the WebView. Release the camera
    // before switching apps, keeping the chosen cells in this component.
    function choose(target = "layout") {
        if (busy) return;
        purpose.current = target;
        setPanel(""); setProblem(""); setTorch(false);
        flushSync(() => setPicking(true));
        gallery.current.multiple = typeof target !== "number";
        gallery.current.value = "";
        try { gallery.current.click(); }
        catch { setPicking(false); setProblem("Couldn’t open the gallery."); }
    }
    useEffect(() => {
        const picker = gallery.current;
        const cancel = () => setPicking(false);
        picker.addEventListener("cancel", cancel);
        return () => picker.removeEventListener("cancel", cancel);
    }, []);
    useEffect(() => {
        if (!picking) return;
        let timeout;
        const resume = () => {
            clearTimeout(timeout);
            timeout = setTimeout(() => { if (!document.hidden) setPicking(false); }, 350);
        };
        window.addEventListener("focus", resume);
        window.addEventListener("chatnova-resume", resume);
        return () => {
            clearTimeout(timeout);
            window.removeEventListener("focus", resume);
            window.removeEventListener("chatnova-resume", resume);
        };
    }, [picking]);
    async function addFiles(files, target) {
        if (!files.length) { setPicking(false); return; }
        const replace = typeof target === "number";
        const strip = target === "strip";
        const capacity = strip ? 12 : replace ? 1 : layout === 1 ? 4 : layout - frames.length;
        setProblem("");
        setSaving(true);
        try {
            if (files.length > capacity) throw Error("Select up to " + capacity + (capacity === 1 ? " photo." : " photos."));
            const count = layout === 1 ? files.length : layout;
            const next = frames.slice(), chosen = [];
            for (const file of files) {
                if (!gallery.current) return;
                const index = replace ? target : next.length;
                if (strip || count === 1) chosen.push(await previewPhoto(file));
                else {
                    const frame = await galleryCell(file, cellAspectFor(mode, count, index));
                    next[index] = frame;
                    chosen.push({ file, thumb: thumbnail(frame) });
                }
            }
            if (!gallery.current) return;
            setPhotos(old => {
                const seen = new Set();
                return [...old, ...chosen].filter(({ file }) => {
                    const key = JSON.stringify([file.name, file.type, file.size, file.lastModified]);
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                }).slice(-12);
            });
            if (strip) return;
            if (count === 1) {
                onPhoto(files[0], { filter, tool: "crop", gallery: true });
                return;
            }
            setFrames(next);
            setLayout(count);
            setZoom(1);
        } catch (err) {
            setProblem(err.name === "Error" ? err.message : "Couldn’t open this photo. Choose another JPEG or PNG.");
        } finally {
            setPicking(false);
            setSaving(false);
        }
    }
    const importInitial = useEffectEvent(files => addFiles(files, "layout"));
    useEffect(() => {
        if (!initialSelection?.length) return;
        const task = requestAnimationFrame(() => importInitial(initialSelection));
        return () => cancelAnimationFrame(task);
    }, [initialSelection]);

    async function capture(tool = "crop") {
        if (saving || (!complete && (!size || !track()))) return;
        setPanel(""); setProblem("");
        setCounting(false);
        setSaving(true);
        try {
            const player = video.current;
            const ratio = layout === 1 && player.clientHeight ? player.clientWidth / player.clientHeight : cellAspect;
            const next = complete ? frames : [...frames, captureCell(player, ratio, zoom)];
            if (!complete && layout > 1 && tool === "crop") {
                setFrames(next);
                setZoom(1);
                if (next.length === layout) setTorch(false);
                return;
            }
            const photo = await combineFrames(next, mode);
            if (gallery.current) onPhoto(photo, { filter, tool });
        } catch {
            setProblem("Could not prepare the photo. Try again or choose another.");
        } finally { setSaving(false); }
    }
    function shutter() {
        setPanel("");
        if (counting) setCounting(false);
        else if (delay && !complete) setCounting(true);
        else capture();
    }
    function changeLayout(count) {
        setLayout(count); setZoom(1); setPanel(""); setProblem("");
    }
    function flip() {
        points.current.clear();
        setTorch(false); setFocus(null); setNotice(""); setZoom(1); setPanel("");
        setFacing(facing === "user" ? "environment" : "user");
    }
    const zoomButton = <button type="button" aria-label="Change zoom" disabled={!size || busy} onClick={() => {
        if (limit === 1) notify("Zoom limited by camera resolution");
        setZoom(zoom > 1 ? 1 : Math.min(limit, 2));
    }}>{Number(zoom.toFixed(1))}×</button>;
    const edit = (Icon, label, key) => <button type="button" aria-label={label}
        disabled={busy || (!complete && (!size || !finalCell))} onClick={() => capture(key)}><Icon/>{label}</button>;
    const layoutsMenu = <div className="lens-options" role="group" aria-label="Photo layout">
        {[1, 2, 3, 4].map(n => <button type="button" key={n} aria-pressed={layout === n}
            disabled={busy || !!frames.length} onClick={() => changeLayout(n)}>{layouts[n]}</button>)}
    </div>;

    return <div className="story-camera viewfinder" data-mode={mode} data-panel={panel} data-layout={layout}>
        <input type="file" hidden accept="image/jpeg,image/png" multiple ref={gallery} aria-label="Select gallery photos"
            onChange={e => addFiles(Array.from(e.target.files || []), purpose.current)}/>
        <div className="lens-space">
            <div className="lens-frame" data-layout={layout} style={{ "--frame": aspect }}>
                {frames.map((frame, i) => <div className="lens-cell" key={i}>
                    <button type="button" className="lens-replace" aria-label={"Replace photo " + (i + 1)}
                        style={{ filter: filterCSS(filter) }} disabled={busy} onClick={() => choose(i)}>
                        <Cell frame={frame}/>
                    </button>
                </div>)}
                <div className="lens-cell lens-live" key="live" hidden={complete}>
                    <video ref={video} autoPlay playsInline muted aria-label="Camera preview"
                        style={{ transform: "scale(" + zoom + ")", filter: filterCSS(filter) }}/>
                    <div className="lens-gestures" data-grid={grid}
                        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
                        {focus && <i style={focus}/>}
                    </div>
                    {counting && <Countdown seconds={delay} onFinish={() => capture()}/>}
                </div>
                {Array.from({ length: Math.max(0, layout - 1 - frames.length) }, (_, index) =>
                    <div className="lens-cell lens-empty" key={"empty" + index}>{index + frames.length + 2}</div>)}
            </div>
        </div>
        <div className="lens-top">
            <button type="button" aria-label="Close camera" onClick={onClose}><X/></button>
            <button type="button" aria-label="Camera settings" aria-expanded={panel === "settings"}
                disabled={busy} onClick={() => togglePanel("settings")}><Settings/></button>
            <button type="button" aria-label="Flash" aria-pressed={torch} onClick={toggleLight} disabled={!size || busy}>
                {torch ? <Zap/> : <ZapOff/>}</button>
        </div>
        {panel === "settings" && <div className="lens-settings" role="group" aria-label="Camera settings">
            <button type="button" aria-pressed={grid} onClick={() => setGrid(!grid)}>Grid<span>{grid ? "On" : "Off"}</span></button>
            <div>Timer{[0, 3, 10].map(n => <button key={n} type="button" aria-pressed={delay === n}
                onClick={() => setDelay(n)}>{n ? n + "s" : "Off"}</button>)}</div>
        </div>}
        {(!size && active || saving) && <span className="lens-wait" role="status">{saving ? "Preparing…" : "Starting camera…"}</span>}
        {!complete && !busy && !frames.length && (!access.ready || cameraError) &&
            <div className="lens-access">
                {!access.ready ? <MediaPermission access={access} purpose="take a photo"/> :
                    <><p role="status">{cameraError}</p>
                        <button type="button" onClick={() => setCameraError("")}>Retry camera</button></>}
                <button type="button" onClick={() => choose()}>Choose photos</button>
            </div>}
        {(notice || problem) && <span className="lens-note" role={problem ? "alert" : "status"}>{problem || notice}</span>}
        <div className="lens-bottom">
            {panel === "filters" ? <FilterStrip selected={filter} sample={sample} disabled={busy} onSelect={setFilter}/> :
                panel === "layout" ? layoutsMenu :
                panel === "tools" ? <div className="lens-options">
                    {edit(Type, "Text", "text")}{edit(Pencil, "Draw", "draw")}
                    <button type="button" onClick={() => togglePanel("filters")}><WandSparkles/>Filters</button>
                </div> : <>
                    <div className="lens-options lens-status">
                        {!complete && size && zoomButton}
                        {delay > 0 && !complete && <span>{delay}s</span>}
                        {complete && <span className="lens-tip">Tap a photo to replace</span>}
                        {layout > 1 && <span role="status">{frames.length} / {layout}</span>}
                        {frames.length > 0 && <button type="button" aria-label="Undo last shot" disabled={busy}
                            onClick={() => { setFrames(frames.slice(0, -1)); setProblem(""); }}><Undo2/></button>}
                        {!!frames.length && cameraError && !complete &&
                            <button type="button" onClick={() => setCameraError("")}>Retry</button>}
                    </div>
                    {!complete && <div className="lens-rail" role="group" aria-label="Selected photos">
                        <button type="button" className="lens-add" disabled={busy}
                            aria-label="Add photos to strip" onClick={() => choose("strip")}>
                            <ImagePlus size={18}/>{!photos.length && "Add photos"}
                        </button>
                        {photos.map(({ file, thumb }, index) => <button type="button" className="lens-thumb" key={index}
                            disabled={busy} aria-label={"Use selected photo " + (index + 1)}
                            onClick={() => addFiles([file], "layout")}><img src={thumb} alt=""/></button>)}
                    </div>}
                </>}
            <div className="lens-actions">
                <button type="button" className="lens-gallery" disabled={busy}
                    aria-label={complete ? "Change last photo" : "Choose from gallery"}
                    onClick={() => choose(complete ? frames.length - 1 : "layout")}>
                    {galleryThumb ? <img alt="" src={galleryThumb}/> : <Images/>}
                </button>
                <button type="button" aria-label="Editing tools" aria-expanded={panel === "tools"}
                    disabled={busy} onClick={() => togglePanel("tools")}><WandSparkles/></button>
                <button type="button" className="lens-shutter" onClick={shutter} disabled={(!size && !complete) || saving || picking}
                    aria-label={complete ? "Use layout" : counting ? "Cancel timer" : "Take photo"}>
                    {complete ? <Check/> : counting && <X/>}
                </button>
                <button type="button" aria-label="Layout" aria-expanded={panel === "layout"} disabled={busy || !!frames.length}
                    onClick={() => togglePanel("layout")}><Grid2X2/></button>
                <button type="button" aria-label="Switch camera" onClick={flip} disabled={!size || busy}><SwitchCamera/></button>
            </div>
            <div className="lens-modes" data-locked={!!frames.length} role="group" aria-label="Camera mode">
                {onMode ? modes.map(name => <button key={name} type="button" aria-pressed={mode === name}
                    disabled={busy || !!frames.length} onClick={() => { onMode(name); setZoom(1); setPanel(""); }}>{name}</button>) :
                    [2, 1, 4].map(n => <button key={n} type="button" aria-pressed={layout === n}
                        disabled={busy || !!frames.length} onClick={() => changeLayout(n)}>{n === 1 ? "Photo" : layouts[n]}</button>)}
            </div>
        </div>
    </div>;
}

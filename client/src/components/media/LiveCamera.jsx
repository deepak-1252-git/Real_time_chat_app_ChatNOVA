import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Blend, Grid2X2, Images, Pencil, Settings, SwitchCamera, Type, Undo2, X, Zap, ZapOff } from "lucide-react";
import { clamp, fingers } from "./editGeometry";
import { useMediaAccess } from "../../hooks/useMediaAccess";
import MediaPermission from "./MediaPermission";
import { aspectFor, captureCell, combineFrames, frameRect, modes } from "./cameraFrames";
import { filterCSS, thumbnail } from "./photoFilters";
import FilterStrip from "./FilterStrip";
import useViewfinder from "./useViewfinder";
import "../../styles/viewfinder.css";

export default function LiveCamera(props) {
    const access = useMediaAccess(true, false);
    if (access.state === "checking") return <div className="story-camera viewfinder" role="status">
        <span className="lens-wait">Opening camera…</span>
        <button type="button" className="lens-cancel" aria-label="Close camera" onClick={props.onClose}><X/></button>
    </div>;
    if (!access.ready) return <div className="story-choice">
        <MediaPermission access={access} purpose="take a photo"/>
        <button type="button" onClick={() => props.onGallery()}>Choose from gallery</button>
    </div>;
    return <Camera {...props}/>;
}

function Cell({ frame }) {
    const node = useRef(null);
    useLayoutEffect(() => { node.current.getContext("2d").drawImage(frame, 0, 0); }, [frame]);
    return <canvas ref={node} width={frame.width} height={frame.height} aria-hidden="true"/>;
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

function Camera({ onPhoto, onError, onGallery, onClose, mode = "chat", onMode,
    initialFilter = "Normal", galleryThumb }) {
    const [facing, setFacing] = useState("environment");
    const { video, size } = useViewfinder(facing, onError);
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
    const aspect = aspectFor(mode), cellAspect = layout === 2 ? aspect * 2 : aspect;
    const available = size ? frameRect(size.width, size.height, cellAspect).w : 0;
    const limit = clamp(Math.floor(available / 36) / 10, 1, 4);
    const zoom = Math.min(limit, magnification);
    const busy = saving || counting;
    const track = () => video.current?.srcObject?.getVideoTracks()[0];
    const finalCell = frames.length + 1 === layout;
    useEffect(() => () => clearTimeout(timer.current), []);

    function notify(text) {
        clearTimeout(timer.current);
        setNotice(text);
        timer.current = setTimeout(() => { setFocus(null); setNotice(""); }, 1800);
    }
    function togglePanel(name) {
        if (name === "filters" && panel !== name) setSample(thumbnail(video.current));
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
        const { w, h, x, y } = frameRect(player.videoWidth, player.videoHeight, cellAspect, zoom);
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

    async function capture(tool = "crop") {
        if (!size || saving || !track()) return;
        setPanel("");
        setCounting(false);
        setSaving(true);
        try {
            const next = [...frames, captureCell(video.current, cellAspect, zoom)];
            if (!finalCell) { setFrames(next); setSaving(false); return; }
            const photo = await combineFrames(next, mode);
            if (video.current) onPhoto(photo, { filter, tool });
        } catch {
            if (video.current) onError("Could not take a photo. Try again or use your gallery.");
        }
    }
    function shutter() {
        setPanel("");
        if (counting) setCounting(false);
        else if (delay) setCounting(true);
        else capture();
    }
    function changeLayout(count) {
        setLayout(count); setZoom(1); setPanel("");
    }
    function flip() {
        points.current.clear();
        setTorch(false); setFocus(null); setNotice(""); setZoom(1); setPanel("");
        setFacing(facing === "user" ? "environment" : "user");
    }
    return <div className="story-camera viewfinder" data-mode={mode} data-panel={panel}>
        <div className="lens-space">
            <div className="lens-frame" data-layout={layout} style={{ "--frame": aspect }}>
                {frames.map((frame, i) => <div className="lens-cell" key={i} style={{ filter: filterCSS(filter) }}>
                    <Cell frame={frame}/>
                </div>)}
                <div className="lens-cell lens-live" key="live">
                    <video ref={video} autoPlay playsInline muted aria-label="Camera preview"
                        style={{ transform: "scale(" + zoom + ")", filter: filterCSS(filter) }}/>
                    <div className="lens-gestures" data-grid={grid}
                        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
                        {focus && <i style={focus}/>}
                    </div>
                    {counting && <Countdown seconds={delay} onFinish={() => capture()}/>}
                </div>
                {Array.from({ length: layout - 1 - frames.length }, (_, index) =>
                    <div className="lens-cell lens-empty" key={"empty" + index}>{index + frames.length + 2}</div>)}
            </div>
        </div>
        <div className="lens-top">
            <button type="button" aria-label="Camera settings" aria-expanded={panel === "settings"}
                disabled={busy} onClick={() => togglePanel("settings")}><Settings/></button>
            <button type="button" aria-label="Flash" aria-pressed={torch} onClick={toggleLight} disabled={!size || busy}>
                {torch ? <Zap/> : <ZapOff/>}</button>
            <button type="button" aria-label="Close camera" onClick={onClose}><X/></button>
        </div>
        {panel === "settings" && <div className="lens-settings" role="group" aria-label="Camera settings">
            <button type="button" aria-pressed={grid} onClick={() => setGrid(!grid)}>Grid<span>{grid ? "On" : "Off"}</span></button>
            <div>Timer{[0, 3, 10].map(n => <button key={n} type="button" aria-pressed={delay === n}
                onClick={() => setDelay(n)}>{n ? n + "s" : "Off"}</button>)}</div>
        </div>}
        {!size && <span className="lens-wait" role="status">Starting camera…</span>}
        {notice && <span className="lens-note" role="status">{notice}</span>}
        <div className="lens-tools" role="group" aria-label="Camera tools">
            {[[Type, "Text", "text"], [Pencil, "Draw", "draw"]].map(([Icon, label, key]) =>
                <button key={key} type="button" aria-label={label} title={"Take photo and " + (key === "text" ? "add text" : "draw")}
                    disabled={!size || busy || !finalCell} onClick={() => capture(key)}><Icon/><span>{label}</span></button>)}
            <button type="button" aria-label="Layout" aria-expanded={panel === "layout"} disabled={busy || !!frames.length}
                onClick={() => togglePanel("layout")}><Grid2X2/><span>Layout</span></button>
            <button type="button" aria-label="Filters" aria-expanded={panel === "filters"} disabled={!size || busy}
                onClick={() => togglePanel("filters")}><Blend/><span>Filters</span></button>
        </div>
        <div className="lens-bottom">
            {panel === "filters" ? <FilterStrip selected={filter} sample={sample} onSelect={setFilter}/> :
                panel === "layout" ? <div className="lens-options" role="group" aria-label="Photo layout">
                    {[1, 2, 4].map(n => <button type="button" key={n} aria-pressed={layout === n}
                        disabled={!!frames.length} onClick={() => changeLayout(n)}>{n === 1 ? "Single" : n === 2 ? "Split" : "Grid"}</button>)}
                </div> : <div className="lens-options">
                    {filter !== "Normal" && <button type="button" disabled={busy} onClick={() => togglePanel("filters")}>{filter}</button>}
                    <button type="button" aria-label="Change zoom" disabled={!size || busy} onClick={() => {
                        if (limit === 1) notify("Zoom limited by camera resolution");
                        setZoom(zoom > 1 ? 1 : Math.min(limit, 2));
                    }}>{Number(zoom.toFixed(1))}×</button>
                    {delay > 0 && <button type="button" disabled={busy} onClick={() => togglePanel("settings")}>{delay}s</button>}
                    {layout > 1 && <span role="status">{frames.length + 1} / {layout}</span>}
                </div>}
            <div className="lens-actions">
                {frames.length ? <button type="button" aria-label="Undo last shot" disabled={busy}
                    onClick={() => { setFrames(frames.slice(0, -1)); setPanel(""); }}><Undo2/></button> :
                    <button type="button" className="lens-gallery" aria-label="Choose from gallery" disabled={busy}
                        onClick={() => onGallery(filter)}>{galleryThumb ? <img alt="" src={galleryThumb}/> : <Images/>}</button>}
                <button type="button" className="lens-shutter" onClick={shutter} disabled={!size || saving}
                    aria-label={counting ? "Cancel timer" : "Take photo"}>{counting && <X/>}</button>
                <button type="button" aria-label="Switch camera" onClick={flip} disabled={!size || busy}><SwitchCamera/></button>
            </div>
            <div className="lens-modes" role="group" aria-label="Camera mode">
                {onMode ? modes.map(name => <button key={name} type="button" aria-label={name[0].toUpperCase() + name.slice(1)} aria-pressed={mode === name}
                    disabled={busy || !!frames.length} onClick={() => { onMode(name); setZoom(1); setPanel(""); }}>{name}</button>) :
                    <span>Chat</span>}
            </div>
        </div>
    </div>;
}

import { useEffect, useId, useRef } from "react";
import { ArrowLeft, ArrowRight, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import Modal from "./Modal";
import "../../styles/story-composer.css";

export function PhotoDialog({ label, title, onBack, onDismiss, closeLabel, busy, locked, className = "", children }) {
    const heading = useRef(null);
    useEffect(() => {
        heading.current?.focus({ preventScroll: true });
        heading.current?.closest("dialog")?.scrollTo(0, 0);
    }, [title]);
    return <Modal className={"story-composer " + className} label={label} onDismiss={onDismiss}>
        <div className="story-shell">
            <header>
                {onBack && <button className="story-icon" type="button" aria-label="Go back"
                    disabled={locked} onClick={onBack}><ArrowLeft /></button>}
                <h2 ref={heading} tabIndex={-1}>{title}</h2>
                <button className="story-icon" type="button" aria-label={closeLabel} disabled={busy}
                    onClick={onDismiss}><X /></button>
            </header>
            {children}
        </div>
    </Modal>;
}

export function CropControls({ view, onChange, ready, ratio, onNext }) {
    return <>
        <div className="story-line">
            <strong>Drag to reposition</strong>
            <button type="button" className="story-reset" onClick={() => onChange({ zoom: 1 })}>
                <RotateCcw /> Reset
            </button>
        </div>
        <div className="story-zoom">
            <ZoomOut /><input type="range" min="1" max="4" step="0.01" aria-label="Zoom"
                value={view.zoom} aria-valuetext={Math.round(view.zoom * 100) + "%"}
                onChange={e => onChange({ ...view, zoom: Number(e.target.value) })} /><ZoomIn />
        </div>
        <p className="story-note">{ratio.join(":")} portrait</p>
        <button type="button" disabled={!ready} className="story-primary" onClick={onNext}>
            Next <ArrowRight />
        </button>
    </>;
}

export function DiscardDraft({ kind, uncertain, onKeep, onDiscard }) {
    const label = "Discard " + kind + " draft?";
    return <Modal className="story-composer story-confirm" label={label} onDismiss={onKeep}>
        <div>
            <h3>{label}</h3>
            <p>{uncertain ? "Your " + kind + " may already be published. Closing won’t remove it." : "Your edits won’t be saved."}</p>
            <button type="button" className="story-primary" onClick={onKeep}>Keep editing</button>
            <button type="button" onClick={onDiscard}>Discard draft</button>
        </div>
    </Modal>;
}

export function PhotoArt() {
    const id = useId();
    return <svg className="story-art" width="208" height="142" viewBox="0 0 208 142" aria-hidden="true">
        <ellipse cx="102" cy="76" rx="96" ry="62" fill="currentColor" opacity=".07"/>
        <g transform="rotate(-14 85 72)">
            <rect x="42" y="17" width="83" height="109" rx="13" fill="#69caa6"/>
            <path d="M42 90 76 53l49 46v15q0 12-13 12H55q-13 0-13-13Z" fill="#259574"/>
        </g>
        <g transform="rotate(9 119 69)">
            <rect x="76" y="11" width="87" height="115" rx="14" fill="#fff"/>
            <clipPath id={id}><rect x="82" y="17" width="75" height="103" rx="9"/></clipPath>
            <g clipPath={"url(#" + id + ")"}>
                <path fill="#a8e6d3" d="M82 17h75v103H82z"/>
                <circle cx="132" cy="45" r="14" fill="#fff3bd"/>
                <path fill="#3fac85" d="M82 55Q106 60 157 108v12H82Z"/>
                <path fill="#0b694e" d="M82 114Q115 65 157 61v60H82Z"/>
                <path fill="#0e493a" d="M82 85Q121 85 157 120H82Z"/>
            </g>
        </g>
        <g fill="currentColor"><path d="M40 10q1 11 11 12-10 1-11 12-1-11-11-12 10-1 11-12Z"/>
            <circle cx="179" cy="57" r="3"/><circle cx="21" cy="83" r="2.5"/></g>
        <circle cx="156" cy="110" r="19" fill="#0c7757" stroke="#fff" strokeWidth="4"/>
        <path d="M149 110h14m-7-7v14" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
    </svg>;
}

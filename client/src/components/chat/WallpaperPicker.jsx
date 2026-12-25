import { useState } from "react";
import { Check, ChevronRight, Wallpaper, X } from "lucide-react";
import Modal from "../media/Modal";
import { designs, saveDesign } from "./wallpapers";
import "../../styles/wallpapers.css";

export default function WallpaperPicker({ preference, compact = false, onToggle }) {
    const [open, setOpen] = useState(false);
    function toggle(value) {
        setOpen(value);
        onToggle?.(value);
    }
    const label = preference.global ? "Default chat wallpaper" : "Chat wallpaper";
    return <>
        <button type="button" className={compact ? "wall-icon" : "wall-entry"} title={label} aria-label={label}
            aria-haspopup="dialog" disabled={!preference.ready} onClick={() => toggle(true)}>
            {compact ? <Wallpaper aria-hidden="true" size={20}/> : <>
                <span className="wall-sample" data-wallpaper={preference.design}/>
                <span><strong>{label}</strong><small>{!preference.global && !preference.value && "Default · "}
                    {designs[preference.design]}</small></span>
                <ChevronRight aria-hidden="true" size={18}/>
            </>}
        </button>
        {open && <Options preference={preference} label={label} close={() => toggle(false)}/>}
    </>;
}

function Options({ preference, close, label }) {
    const { key, global, base, value } = preference;
    const [choice, setChoice] = useState(global ? base : value);
    const [failed, setFailed] = useState(false);
    function apply() {
        if (!saveDesign(key, choice)) return setFailed(true);
        window.dispatchEvent(new Event("chatnova-wallpaper"));
        close();
    }
    function card(id, name, inherit = false) {
        const selected = choice === id;
        return <label className={inherit ? "wall-inherit" : "wall-option"} key={id || "default"}>
            <input type="radio" name="wallpaper" checked={selected} onChange={() => setChoice(id)}/>
            <span className="wall-sample" data-wallpaper={id || base}/>
            <span>{name}</span>
            {selected && <span className="wall-check"><Check size={14} strokeWidth={3} aria-hidden="true"/></span>}
        </label>;
    }
    return <Modal className="wall-dialog" label={label} onDismiss={close}>
        <div className="wall-sheet">
            <header><h2>{label}</h2>
                <button type="button" aria-label="Close wallpaper picker" onClick={close}><X size={20}/></button>
            </header>
            <div className="wall-options">
                <p>{global ? "Applies to chats without a custom wallpaper on this device." :
                    "Only you see this background on this device."}</p>
                <div className="wall-preview" data-wallpaper={choice || base} aria-hidden="true">
                    <span>Sunset walk today?</span><span>See you at six!</span>
                </div>
                <div className="wall-grid" role="radiogroup" aria-label="Wallpaper">
                    {!global && card(null, "Use default · " + designs[base], true)}
                    {Object.entries(designs).map(([id, name]) => card(id, name))}
                </div>
                {failed && <p role="alert">Couldn’t save. Check storage access and use HTTPS or localhost.</p>}
            </div>
            <footer>
                <button type="button" onClick={close}>Cancel</button>
                <button type="button" onClick={apply}>Save wallpaper</button>
            </footer>
        </div>
    </Modal>;
}

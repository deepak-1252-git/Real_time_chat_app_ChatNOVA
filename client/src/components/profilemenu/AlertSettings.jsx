import { useState } from "react";

function initialHours() {
    return { enabled: false, start: "22:00", end: "07:00", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" };
}

export default function AlertSettings({ settings, saving, update }) {
    const [hours, setHours] = useState(() => settings.quietHours || initialHours());
    const [zones] = useState(() => [...new Set([hours.timeZone, "UTC", ...(Intl.supportedValuesOf?.("timeZone") || [])])].sort());
    const change = (name, value) => setHours(current => ({ ...current, [name]: value }));
    const saved = settings.quietHours || initialHours();
    const changed = Object.keys(hours).some(key => hours[key] !== saved[key]);
    const invalid = hours.start === hours.end || !hours.start || !hours.end;
    return <>
        {[
            ["messageSounds", "Direct message sounds"],
            ["requestSounds", "Connection request sounds"]
        ].map(([key, label]) => <div className="settings-option" key={key}>
            <strong>{label}</strong>
            <button type="button" role="switch" aria-label={label} aria-checked={settings[key] !== false}
                className={"settings-switch " + (settings[key] !== false ? "is-on" : "")} disabled={saving}
                onClick={() => update(key, settings[key] === false)}><span /></button>
        </div>)}
        <form className="quiet-hours" onSubmit={event => {
            event.preventDefault();
            if (changed && !invalid && !saving) update("quietHours", hours);
        }}>
            <div className="settings-option">
                <strong>Quiet hours</strong>
                <button type="button" aria-label="Quiet hours" role="switch" aria-checked={hours.enabled}
                    className={"settings-switch " + (hours.enabled ? "is-on" : "")} disabled={saving}
                    onClick={() => setHours(hours.enabled ? { ...saved, enabled: false } : { ...hours, enabled: true })}>
                    <span/>
                </button>
            </div>
            <p>Silence message and connection request sounds during this daily schedule.</p>
            {(hours.enabled || saved.enabled) && <fieldset disabled={saving || !hours.enabled}>
                <label>Start time<input type="time" required value={hours.start} onChange={e => change("start", e.target.value)} /></label>
                <label>End time<input type="time" required value={hours.end} onChange={e => change("end", e.target.value)} /></label>
                <label className="quiet-zone">Time zone<select value={hours.timeZone} onChange={e => change("timeZone", e.target.value)}>
                    {zones.map(zone => <option key={zone}>{zone}</option>)}
                </select></label>
            </fieldset>}
            {hours.enabled && invalid && <p role="alert">Choose different start and end times.</p>}
            {changed && <button type="submit" className="settings-password-open" disabled={saving || invalid}>Save quiet hours</button>}
        </form>
    </>;
}

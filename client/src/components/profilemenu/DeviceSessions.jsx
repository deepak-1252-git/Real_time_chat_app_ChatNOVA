import { useDialogBack } from "../../hooks/useMobileBack";
import { useCallback, useEffect, useRef, useState } from "react";
import { Laptop, Smartphone, X } from "lucide-react";
import { groupSessions } from "./groupSessions";
import { authFetch } from "../../auth/webSession";
import "../../styles/devices.css";

const endpoint = `${import.meta.env.VITE_API_URL || ""}/api/auth/sessions`;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

export default function DeviceSessions({ onClose, inline = false }) {
    const root = useRef(null);
    useDialogBack(root, !inline);
    const request = useRef(null);
    const listHeading = useRef(null);
    const cancelButton = useRef(null);
    const [current, setCurrent] = useState(null);
    const [devices, setDevices] = useState([]);
    const [cursor, setCursor] = useState(null);
    const [loading, setLoading] = useState(true);
    const [confirmId, setConfirmId] = useState(null);
    const [removing, setRemoving] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const load = useCallback(async (before) => {
        const controller = new AbortController();
        request.current?.abort();
        request.current = controller;
        setLoading(true);
        setError("");
        try {
            const query = before ? "?before=" + encodeURIComponent(before) : "";
            const res = await authFetch(endpoint + query, { signal: controller.signal });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || "Could not load your devices.");
            if (controller.signal.aborted) return;
            setCurrent(data.current);
            setDevices(previous => before ? [...previous, ...data.devices] : data.devices);
            setCursor(data.nextCursor);
        } catch (err) {
            if (!controller.signal.aborted) setError(err.message || "Could not load your devices.");
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const panel = root.current;
        if (!inline) panel?.showModal();
        load(null);
        return () => {
            request.current?.abort();
            if (!inline) panel?.close();
        };
    }, [load, inline]);

    useEffect(() => { if (confirmId) cancelButton.current?.focus(); }, [confirmId]);

    function cancel() {
        const target = root.current?.querySelector(`[data-device-id="${confirmId}"]`);
        setConfirmId(null);
        setError("");
        requestAnimationFrame(() => target?.focus());
    }

    async function revoke() {
        if (!confirmId || removing) return;
        const target = confirmId;
        setRemoving(true);
        setError("");
        setNotice("");
        try {
            const res = await authFetch(endpoint + "/" + encodeURIComponent(target), { method: "DELETE" });
            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.message || "Could not confirm sign-out.");
            }
            setDevices(previous => target === "others" ? [] : previous.filter(item => item.id !== target));
            if (target === "others") setCursor(null);
            setConfirmId(null);
            setNotice(target === "others" ? "Other devices signed out." : "Session signed out.");
            listHeading.current?.focus();
        } catch (err) {
            setError(err.message || "Could not confirm sign-out. Try again.");
        } finally { setRemoving(false); }
    }

    function action(id, label) {
        return confirmId === id ? <div className="device-confirm">
            <p>{id === "others" ? "Sign out everywhere except this session?" : "Sign out this session?"}</p>
            <div>
                <button type="button" ref={cancelButton} onClick={cancel} disabled={removing}>Cancel</button>
                <button type="button" className="device-commit" onClick={revoke} disabled={removing}>
                    {removing ? "Signing out…" : "Confirm sign-out"}
                </button>
            </div>
        </div> : <button type="button" data-device-id={id} disabled={loading || removing || Boolean(confirmId)}
            onClick={() => { setConfirmId(id); setError(""); setNotice(""); }}>{label}</button>;
    }

    const content = <>
        {current && <>
            <ul ref={listHeading} tabIndex={-1} className="device-list">
                {groupSessions(current, devices).map(({ name, sessions }) => {
                    const Icon = ["Android", "iOS"].includes(sessions[0].platform) ? Smartphone : Laptop;
                    return <li key={name}>
                        <details>
                            <summary>
                                <Icon size={17}/>
                                <strong>{name}</strong>
                                {sessions.length > 1 && <small aria-label={sessions.length + " sessions"}>×{sessions.length}</small>}
                                {sessions[0].id === current.id && <small>This device</small>}
                            </summary>
                            {sessions.map(row => <div className="session-line" key={row.id}>
                                <time dateTime={row.signedInAt}>{dateFormat.format(new Date(row.signedInAt))}</time>
                                {row.id === current.id ? <strong>Current</strong> : action(row.id, "Sign out")}
                            </div>)}
                        </details>
                    </li>;
                })}
            </ul>
            <p className="devices-muted">Sessions with the same app and platform are grouped. Tap to see sign-in times.</p>
            {devices.length || cursor ? action("others", "Sign out other devices") :
                <p className="devices-muted">You’re signed in only here.</p>}
        </>}
        {loading && <p role="status" className="devices-muted">Loading devices…</p>}
        {error && <p role="alert" className="device-error">{error}</p>}
        {notice && <p role="status" className="device-success">{notice}</p>}
        {!loading && !current && error && <button type="button" className="device-action" onClick={() => load(null)}>Retry</button>}
        {cursor && <button type="button" className="device-action" disabled={loading || Boolean(confirmId)} onClick={() => load(cursor)}>Show more devices</button>}
    </>;

    if (inline) {
        return <section className="devices-inline" ref={root} aria-label="Signed-in devices">{content}</section>;
    }

    return (
        <dialog className="devices-dialog" ref={root} aria-labelledby="devices-title"
            onCancel={event => { event.preventDefault(); if (removing) return; if (confirmId) cancel(); else onClose?.(); }}>
            <header className="devices-heading">
                <h2 id="devices-title">Signed-in devices</h2>
                <button type="button" className="devices-close" aria-label="Close devices" onClick={onClose} disabled={removing}>
                    <X size={20} aria-hidden="true" />
                </button>
            </header>
            {content}
        </dialog>
    );
}

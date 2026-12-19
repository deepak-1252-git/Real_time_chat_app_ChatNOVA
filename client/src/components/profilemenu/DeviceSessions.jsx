import { useDialogBack } from "../../hooks/useMobileBack";
import { useCallback, useEffect, useRef, useState } from "react";
import { Laptop, Smartphone, X } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import "../../styles/devices.css";

const endpoint = `${import.meta.env.VITE_API_URL || ""}/api/auth/sessions`;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

function DeviceRow({ session, current = false, children }) {
    const Icon = ["Android", "iOS"].includes(session.platform) ? Smartphone : Laptop;
    const name = session.browser ? `${session.browser} on ${session.platform}` : session.platform;
    return (
        <li className="device-row">
            <div className="device-info">
                <span className="device-icon"><Icon size={21} aria-hidden="true" /></span>
                <div>
                    <strong>{name === "Unknown" ? "Unidentified device" : name}</strong>
                    <p>Signed in <time dateTime={session.signedInAt}>{dateFormat.format(new Date(session.signedInAt))}</time></p>
                </div>
                {current && <span className="device-current">This session</span>}
            </div>
            {children}
        </li>
    );
}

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
            setDevices(previous => previous.filter(item => item.id !== target));
            setConfirmId(null);
            setNotice("Session signed out.");
            listHeading.current?.focus();
        } catch (err) {
            setError(err.message || "Could not confirm sign-out. Try again.");
        } finally { setRemoving(false); }
    }

    const content = <>
        <p className="devices-intro">Each sign-in appears separately, even on the same device.</p>
        {current && <>
            <ul className="device-list"><DeviceRow session={current} current /></ul>
            <h3 ref={listHeading} tabIndex={-1}>Other sessions</h3>
            {devices.length === 0 && !cursor && <p className="devices-muted">You’re signed in only here.</p>}
            <ul className="device-list">
                {devices.map(session => (
                    <DeviceRow session={session} key={session.id}>
                        <button type="button" className="device-action" data-device-id={session.id}
                            hidden={confirmId === session.id} disabled={loading || removing}
                            onClick={() => { setConfirmId(session.id); setError(""); setNotice(""); }}>Sign out</button>
                        {confirmId === session.id && <div className="device-confirm">
                            <p>Sign out this session? Its open chats will disconnect.</p>
                            <div><button type="button" ref={cancelButton} disabled={removing} onClick={cancel}>Cancel</button>
                            <button type="button" className="device-commit" disabled={removing} onClick={revoke}>
                                {removing ? "Signing out…" : "Confirm sign-out"}
                            </button></div>
                        </div>}
                    </DeviceRow>
                ))}
            </ul>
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

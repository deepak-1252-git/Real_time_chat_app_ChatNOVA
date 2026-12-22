export default function MediaPermission({ access, purpose }) {
    const { state, devices, act } = access;
    if (access.ready) return null;
    if (state === "checking") return <p role="status">Checking device access…</p>;
    const denied = state === "denied";
    const error = state === "error";
    return <div className="media-permission">
        <p role="status">{error ? "Check Settings → Apps → ChatNOVA → Permissions, then try again."
            : denied ? "Your " + devices + " access is off. Allow it in ChatNOVA settings to " + purpose + "."
                : "ChatNOVA needs your " + devices + " to " + purpose + "."}</p>
        <button type="button" className="primary" onClick={act}>
            {error ? "Check again" : denied ? "Open app settings" : "Allow " + devices}
        </button>
    </div>;
}

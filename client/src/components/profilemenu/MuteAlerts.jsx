import { useEffect, useState } from "react";
import { authFetch } from "../../auth/webSession";

async function muteRequest(peer, method, signal) {
    const base = import.meta.env.VITE_API_URL || "";
    const response = await authFetch(base + "/api/v1/notification-mutes/" + encodeURIComponent(peer),
        { method, signal, cache: "no-store" });
    if (!response.ok) throw new Error("Could not check alert sounds. Try again.");
    return (await response.json()).muted;
}

export default function MuteAlerts({ peer }) {
    const [muted, setMuted] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setMuted(null);
        setError("");
        muteRequest(peer, "GET", controller.signal).then(value => {
            if (!controller.signal.aborted) setMuted(value);
        }).catch(() => {
            if (!controller.signal.aborted) setError("Could not load alert sounds.");
        });
        return () => controller.abort();
    }, [peer, attempt]);

    async function toggle() {
        setBusy(true);
        setError("");
        try { setMuted(await muteRequest(peer, muted ? "DELETE" : "PUT")); }
        catch { setMuted(null); setError("Could not confirm the change."); }
        finally { setBusy(false); }
    }

    return <div className="peer-safety">
        {muted !== null && <button type="button" disabled={busy} aria-pressed={muted}
            onClick={toggle}>{muted ? "Unmute alert sounds" : "Mute alert sounds"}</button>}
        {muted !== null && <p>Muting also hides this account’s updates in Activity.</p>}
        {error && <><p role="status">{error}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>Retry alert sounds</button></>}
    </div>;
}

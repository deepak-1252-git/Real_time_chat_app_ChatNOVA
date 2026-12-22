import { useEffect, useRef, useState } from "react";
import { useMobileBack } from "../../hooks/useMobileBack";
import { authFetch, remoteSignOutHandler } from "../../auth/webSession";
import { emailRequest } from "../../auth/emailCodes";
import EmailCode from "../auth/EmailCode";

export default function ChangePasswordModal({ onClose, account }) {
    const first = account.hasPassword === false;
    const [proof, setProof] = useState(null);
    const [visible, setVisible] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [done, setDone] = useState(false);
    const panel = useRef(null);

    useMobileBack(true, () => { if (!busy) onClose(); });
    useEffect(() => {
        const escape = event => {
            if (event.key === "Escape" && !busy) {
                event.stopPropagation();
                onClose();
            }
        };
        document.addEventListener("keydown", escape, true);
        return () => document.removeEventListener("keydown", escape, true);
    }, [onClose, busy]);
    useEffect(() => {
        panel.current?.querySelector("input, .code-primary, .password-done")?.focus();
    }, [proof, done]);

    async function submit(event) {
        event.preventDefault();
        if (busy || !proof) return;
        const fields = new FormData(event.currentTarget);
        const currentPassword = fields.get("currentPassword");
        const newPassword = fields.get("newPassword");
        const confirmPassword = fields.get("confirmPassword");
        if (newPassword !== confirmPassword) return setError("Passwords do not match.");
        if (currentPassword === newPassword) return setError("Choose a different password.");
        setError("");
        setBusy(true);
        try {
            if (first) {
                const finish = remoteSignOutHandler();
                await emailRequest("recovery", "confirm", { id: proof.id, token: proof.token, password: newPassword });
                finish();
                return;
            }
            const response = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/users/me/password", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ currentPassword, newPassword, confirmPassword, token: proof.token })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.message || "Unable to change password.");
            setProof(null);
            setDone(true);
        } catch (err) {
            setError(err.message || "Unable to change password.");
        } finally { setBusy(false); }
    }

    return <div className="profile-modal-backdrop change-password-backdrop"
        onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
        <section className="profile-modal change-password-modal" role="dialog" aria-modal="true"
            ref={panel} aria-labelledby="change-password-title">
            <div className="profile-modal-heading">
                <h2 id="change-password-title">{first ? "Set a password" : "Change password"}</h2>
                <button type="button" className="profile-modal-close" onClick={onClose}
                    aria-label="Close change password" disabled={busy}>×</button>
            </div>
            {done ? <>
                <p role="status">Your password has been changed.</p>
                <button type="button" className="password-done" onClick={onClose}>Done</button>
            </> : !proof ?
                <EmailCode accountEmail={account.email} purpose={first ? "recovery" : "change"} onVerified={setProof}/> :
                <form className="change-password-form" onSubmit={submit}>
                    <p className="change-password-subtitle">{first
                        ? "Setting your first password signs you out on all devices."
                        : "Email verified. Choose a new password with at least 8 characters."}</p>
                    {!first && <label>Current password
                        <input type={visible ? "text" : "password"} name="currentPassword" autoComplete="current-password" required />
                    </label>}
                    <label>New password
                        <input type={visible ? "text" : "password"} name="newPassword" autoComplete="new-password" minLength={8} required />
                    </label>
                    <label>Confirm new password
                        <input type={visible ? "text" : "password"} name="confirmPassword" autoComplete="new-password" minLength={8} required />
                    </label>
                    <label className="change-password-show-toggle">
                        <input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} />
                        Show passwords
                    </label>
                    {error && <div role="alert">{error} <button type="button" disabled={busy}
                        onClick={() => { setProof(null); setError(""); setVisible(false); }}>Request another code</button></div>}
                    <div className="change-password-actions">
                        <button type="button" className="change-password-cancel" onClick={onClose} disabled={busy}>Cancel</button>
                        <button type="submit" className="settings-password-submit" disabled={busy}>
                            {busy ? "Saving…" : first ? "Set password" : "Update password"}
                        </button>
                    </div>
                </form>}
        </section>
    </div>;
}

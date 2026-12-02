import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { KeyRound, MailCheck } from "lucide-react";
import "../styles/signup.css";

export default function Recovery({ confirm = false }) {
    const { hash } = useLocation();
    const [link] = useState(() => new URLSearchParams(hash.slice(1)));
    const [email, setEmail] = useState("");
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const id = link.get("id");
    const token = link.get("token");
    const missing = confirm && (!/^[a-f\d]{24}$/.test(id || "") || !/^[\w-]{43}$/.test(token || ""));

    useEffect(() => {
        if (confirm && window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    }, [confirm]);
    useEffect(() => {
        if (!cooldown) return;
        const timer = window.setTimeout(() => setCooldown(n => n - 1), 1000);
        return () => clearTimeout(timer);
    }, [cooldown]);

    async function submit(event) {
        event.preventDefault();
        if (busy || cooldown) return;
        setError("");
        const fields = new FormData(event.currentTarget);
        const password = fields.get("password");
        if (confirm && password !== fields.get("repeat")) { setError("Passwords do not match."); return; }
        setBusy(true);
        try {
            const response = await fetch((import.meta.env.VITE_API_URL || "") + "/api/auth/recovery/" + (confirm ? "confirm" : "start"), {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(confirm ? { id, token, password } : { email })
            });
            if (!response.ok) {
                const data = await response.json();
                throw new Error(data.message || "Recovery is unavailable. Try again.");
            }
            setDone(true);
            if (!confirm) setCooldown(60);
        } catch (err) { setError(err.message || "Could not reach ChatNOVA. Try again."); }
        finally { setBusy(false); }
    }

    let title = "Forgot your password?";
    let description = "Enter your verified email address to request a reset link.";
    if (confirm) {
        title = "Choose a new password";
        description = "Resetting your password signs you out of your previous sessions.";
    }
    if (missing) {
        title = "Open your reset link";
        description = "Reopen the link from your email or request a new one below.";
    } else if (done) {
        title = confirm ? "Password reset" : "Check your inbox";
        description = confirm ? "Sign in with your new password to return to your chats." :
            "If " + email + " belongs to a verified account, a link will arrive shortly. It expires after 15 minutes.";
    }
    const Icon = !confirm && done ? MailCheck : KeyRound;
    return <main className="signup-page"><section className="signup-card" aria-labelledby="reset-title">
        <div className="signup-brand"><img src="/favicon.jpg" width="28" height="28" alt="" />ChatNOVA</div>
        <div className="signup-icon"><Icon aria-hidden="true" size={28} /></div>
        <h1 id="reset-title">{title}</h1><p aria-live="polite">{description}</p>
        {!missing && !(confirm && done) && <form onSubmit={submit}>
            {!confirm && !done && <label>Email address<input type="email" autoComplete="email" required maxLength={254}
                value={email} onChange={event => setEmail(event.target.value)} /></label>}
            {confirm && <>
                <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={8} /></label>
                <label>Confirm new password<input name="repeat" type="password" autoComplete="new-password" required minLength={8} /></label>
            </>}
            {error && <div role="alert">{error}</div>}
            <button disabled={busy || cooldown > 0}>{busy ? "Please wait…" : confirm ? "Reset password" :
                cooldown ? "Resend in " + cooldown + "s" : done ? "Resend email" : "Send reset link"}</button>
        </form>}
        {!confirm && done && <button className="signup-text" onClick={() => { setDone(false); setCooldown(0); setError(""); }}>Change email address</button>}
        {confirm && !done && <Link to="/forgot-password">Request another link</Link>}
        <Link to="/login">{confirm && done ? "Sign in with new password" : "Back to sign in"}</Link>
    </section></main>;
}

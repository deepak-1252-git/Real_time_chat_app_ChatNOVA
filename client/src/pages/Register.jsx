import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Mail, MailCheck } from "lucide-react";
import "../styles/signup.css";

async function signup(action, body) {
    const response = await fetch((import.meta.env.VITE_API_URL || "") + "/api/auth/signup/" + action, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Please try again.");
}

export default function Register({ confirm = false }) {
    const { hash } = useLocation();
    const [link] = useState(() => new URLSearchParams(hash.slice(1)));
    const [email, setEmail] = useState(confirm ? link.get("email") || "" : "");
    const [sent, setSent] = useState(false);
    const [complete, setComplete] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [remaining, setRemaining] = useState(0);
    const invalidLink = confirm && (!email || !/^[\w-]{43}$/.test(link.get("token") || ""));
    useEffect(() => {
        if (confirm && window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    }, [confirm]);

    useEffect(() => {
        if (remaining === 0) return;
        const timer = window.setTimeout(() => setRemaining(value => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [remaining]);

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        setError("");
        const fields = new FormData(event.currentTarget);
        if (confirm && fields.get("password") !== fields.get("repeat")) {
            setError("Passwords do not match."); return;
        }
        setBusy(true);
        try {
            if (confirm) {
                await signup("confirm", { token: link.get("token"), email, username: fields.get("username"), password: fields.get("password") });
                setComplete(true);
            } else {
                await signup("start", { email });
                setSent(true); setRemaining(60);
            }
        } catch (err) { setError(err.message || "Could not reach ChatNOVA. Try again."); }
        finally { setBusy(false); }
    }

    const Icon = sent || complete ? MailCheck : Mail;
    const title = complete ? "Email verified" : invalidLink ? "Open your email link" :
        confirm ? "Finish your account" : sent ? "Check your inbox" : "Create your account";
        
    return <main className="signup-page">
        <section className="signup-card" aria-labelledby="signup-title">
            <div className="signup-brand">
                <img src="/favicon.jpg" width="28" height="28" alt="" />ChatNOVA</div>
            <div className="signup-icon">
                <Icon aria-hidden="true" size={28} />
            </div>
            <h1 id="signup-title">{title}</h1>
            <p aria-live="polite">
                {complete ? "Your account is ready. Sign in to start chatting." :
                    invalidLink ? "Reopen the link in your inbox, or request a fresh one below." :
                        confirm ? "Choose a username and password for " + email + "." :
                            sent ? "If " + email + " can be registered, you’ll receive a link to finish signing up. Check spam too." :
                                "We’ll email you a link to verify your address before you choose a username and password."}
            </p>

            {!invalidLink && !complete &&
                <form onSubmit={submit}>
                    {!confirm && !sent && <label>Email address<input type="email" name="email" autoComplete="email" required
                        maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>}
                    {confirm && <>
                        <label>Username<input name="username" required autoComplete="username" pattern="[A-Za-z0-9_]{3,20}"
                            title="3–20 letters, digits or underscores" /></label>
                        <label>Password<input type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
                        <label>Confirm password<input type="password" name="repeat" required autoComplete="new-password" /></label>
                        <label className="signup-consent"><input type="checkbox" required />I agree to the Terms &amp; Conditions.</label>
                    </>}
                    {error && <div role="alert">{error}</div>}
                    <button disabled={busy || remaining > 0}>{busy ? "Please wait…" : confirm ? "Verify and create account" :
                        sent ? remaining ? "Resend in " + remaining + "s" : "Resend email" : "Send verification link"}</button>
                </form>}
            {sent && <button className="signup-text" onClick={() => { setError(""); setSent(false); setRemaining(0); }}>Change email address</button>}
            {confirm && !complete && <Link to="/register">Request a new link</Link>}
            <Link to="/login">{complete ? "Continue to sign in" : "Back to sign in"}</Link>
        </section>
    </main>;
}

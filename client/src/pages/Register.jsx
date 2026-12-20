import { android } from "../android/bridge";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import GoogleSignIn from "../components/auth/GoogleSignIn";
import { signInWithGoogle } from "../auth/webSession";
import AuthShell, { AuthNav } from "../components/auth/AuthShell";


async function signup(action, body) {
    const response = await fetch((import.meta.env.VITE_API_URL || "") + "/api/auth/signup/" + action, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Please try again.");
}

export default function Register({ confirm = false }) {
    const navigate = useNavigate();
    const { hash } = useLocation();
    const [link] = useState(() => new URLSearchParams(hash.slice(1)));
    const [email, setEmail] = useState(confirm ? link.get("email") || "" : "");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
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

    async function continueWithGoogle(credential) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            await signInWithGoogle(credential, android);
            navigate("/chat", { replace: true });
        } catch (err) {
            setError(err.message || "Could not sign in. Please try again.");
        } finally {
            setBusy(false);
        }
    }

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
                await signup("confirm", { token: link.get("token"), email, username: fields.get("username"), password: fields.get("password"), bio: fields.get("bio") });
                setComplete(true);
            } else {
                await signup("start", { email });
                setSent(true); setRemaining(60);
            }
        } catch (err) { setError(err.message || "Could not reach ChatNOVA. Try again."); }
        finally { setBusy(false); }
    }

    const title = complete ? "Email verified" : invalidLink ? "Open your email link" :
        confirm ? "Finish your account" : sent ? "Check your inbox" : "Create your account";
        
    return <AuthShell>
        <section className="auth-pane" aria-labelledby="signup-title">
            <AuthNav back="/login"/>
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
                        <div><label htmlFor="signup-password">Password</label><div className="signup-password-field">
                            <input id="signup-password" type={showPassword ? "text" : "password"} name="password" required minLength={8}
                                autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)}/>
                            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
                                {showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button>
                        </div>{password && <small className="password-hint">{password.length < 8 ? "Use at least 8 characters." : "Minimum length reached."}</small>}</div>
                        <label>Confirm password<input type="password" name="repeat" required autoComplete="new-password" /></label>
                        <label>Short bio (optional)<input name="bio" maxLength={120} placeholder="A little about you"/></label>
                        <label className="check-row"><input type="checkbox" required />I agree to the Terms &amp; Conditions.</label>
                    </>}
                    {error && <div role="alert">{error}</div>}
                    <button disabled={busy || remaining > 0}>{busy ? "Please wait…" : confirm ? "Verify and create account" :
                        sent ? remaining ? "Resend in " + remaining + "s" : "Resend email" : "Send verification link"}</button>
                </form>}
            {!confirm && !sent && import.meta.env.VITE_GOOGLE_SIGN_IN === "true" &&
                <GoogleSignIn disabled={busy} onCredential={continueWithGoogle} />}
            {sent && <button className="signup-text" onClick={() => { setError(""); setSent(false); setRemaining(0); }}>Change email address</button>}
            {confirm && !complete && <Link to="/register">Request a new link</Link>}
            <Link to="/login">{complete ? "Continue to sign in" : "Back to sign in"}</Link>
        </section>
    </AuthShell>;
}

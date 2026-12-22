import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import GoogleSignIn from "../components/auth/GoogleSignIn";
import EmailCode from "../components/auth/EmailCode";
import { emailRequest } from "../auth/emailCodes";
import { signIn, signInWithGoogle } from "../auth/webSession";
import AuthShell from "../components/auth/AuthShell";

export default function Register({ confirm = false }) {
    const navigate = useNavigate();
    const { hash } = useLocation();
    const [proof, setProof] = useState(() => {
        if (!confirm) return null;
        const link = new URLSearchParams(hash.slice(1));
        return { email: link.get("email"), token: link.get("token") };
    });
    const [showPassword, setShowPassword] = useState(false);
    const [created, setCreated] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const invalid = proof && (!proof.email || !/^[\w-]{43}$/.test(proof.token || ""));
    useEffect(() => {
        if (confirm && window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    }, [confirm]);

    async function continueWithGoogle(credential) {
        if (busy) return;
        setBusy(true);
        try {
            await signInWithGoogle(credential, true);
            navigate("/chat", { replace: true });
        } catch (err) { setError(err.message || "Could not sign in."); }
        finally { setBusy(false); }
    }

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        const fields = new FormData(event.currentTarget);
        const password = fields.get("password");
        if (password !== fields.get("repeat")) return setError("Passwords do not match.");
        setBusy(true);
        setError("");
        try {
            await emailRequest("signup", "confirm", { ...proof, username: fields.get("username"), password, bio: fields.get("bio") });
            try {
                await signIn(proof.email, password, true);
                navigate("/chat", { replace: true });
            } catch {
                // The account has already been created even if the session service went offline.
                setCreated(true);
            }
        } catch (err) { setError(err.message || "Could not reach ChatNOVA. Try again."); }
        finally { setBusy(false); }
    }

    return <AuthShell>
        <section className="auth-pane" aria-label="Create an account">
            {created ? <>
                <h1>Account created</h1>
                <p>Automatic sign-in didn’t finish. Sign in with your new password.</p>
            </> : !proof ? <EmailCode purpose="signup" onVerified={value => { setProof(value); setError(""); }}>
                {import.meta.env.VITE_GOOGLE_SIGN_IN === "true" &&
                    <GoogleSignIn disabled={busy} onCredential={continueWithGoogle} />}
            </EmailCode> : invalid ? <h1>Request a new code</h1> : <>
                <h1>Finish your account</h1>
                <p>Choose your username and password for {proof.email}.</p>
                <form onSubmit={submit}>
                    <label>Username<input name="username" required autoComplete="username" pattern="[A-Za-z0-9_]{3,20}"
                        title="3–20 letters, digits or underscores" placeholder="Choose a username" /></label>
                    <div><label htmlFor="signup-password">Password</label><div className="signup-password-field">
                        <input id="signup-password" type={showPassword ? "text" : "password"} name="password" required minLength={8}
                            autoComplete="new-password" placeholder="At least 8 characters"/>
                        <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
                            {showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button>
                    </div></div>
                    <label>Confirm password<input type="password" name="repeat" required autoComplete="new-password" /></label>
                    <label>Short bio (optional)<input name="bio" maxLength={120} placeholder="A little about you"/></label>
                    <label className="check-row"><input type="checkbox" required />I agree to the Terms &amp; Conditions.</label>
                    <button disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
                </form>
            </>}
            {error && <div role="alert">{error}</div>}
            {proof && !created && (invalid || error) && <Link to="/register" onClick={() => { setProof(null); setError(""); }}>Request a new code</Link>}
            <Link to="/login">{created ? "Sign in" : "Back to sign in"}</Link>
        </section>
    </AuthShell>;
}

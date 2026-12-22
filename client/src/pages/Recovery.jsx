import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import AuthShell from "../components/auth/AuthShell";
import EmailCode from "../components/auth/EmailCode";
import { emailRequest } from "../auth/emailCodes";

export default function Recovery({ confirm = false }) {
    const { hash } = useLocation();
    const [proof, setProof] = useState(() => {
        if (!confirm) return null;
        const link = new URLSearchParams(hash.slice(1));
        return { id: link.get("id"), token: link.get("token") };
    });
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const missing = proof && (!/^[a-f\d]{24}$/.test(proof.id || "") || !/^[\w-]{43}$/.test(proof.token || ""));

    useEffect(() => {
        if (confirm && window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    }, [confirm]);

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        const fields = new FormData(event.currentTarget);
        const password = fields.get("password");
        if (password !== fields.get("repeat")) return setError("Passwords do not match.");
        setBusy(true);
        setError("");
        try {
            await emailRequest("recovery", "confirm", { id: proof.id, token: proof.token, password });
            setDone(true);
        } catch (err) { setError(err.message || "Could not reach ChatNOVA. Try again."); }
        finally { setBusy(false); }
    }

    return <AuthShell><section className="auth-pane" aria-label="Password recovery">
        {done ? <>
            <h1>Password reset</h1>
            <p>Sign in with your new password to return to your chats.</p>
        </> : !proof ? <EmailCode purpose="recovery" onVerified={setProof}/> :
            missing ? <h1>Request a new code</h1> : <>
                <h1>Choose a new password</h1>
                <p>Resetting your password signs you out on all devices.</p>
                <form onSubmit={submit}>
                    <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={8} /></label>
                    <label>Confirm new password<input name="repeat" type="password" autoComplete="new-password" required minLength={8} /></label>
                    {error && <div role="alert">{error}</div>}
                    <button disabled={busy}>{busy ? "Resetting…" : "Reset password"}</button>
                </form>
            </>}
        {proof && !done && (error || missing) && <Link to="/forgot-password" onClick={() => { setProof(null); setError(""); }}>Request another code</Link>}
        <Link to="/login">{done ? "Sign in with new password" : "Back to sign in"}</Link>
    </section></AuthShell>;
}

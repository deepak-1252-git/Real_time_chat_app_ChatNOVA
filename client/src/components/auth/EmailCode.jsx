import { useEffect, useRef, useState } from "react";
import { Mail, MailCheck } from "lucide-react";
import { emailRequest } from "../../auth/emailCodes";
import "../../styles/email-code.css";

export default function EmailCode({ purpose, accountEmail, onVerified, children }) {
    const [email, setEmail] = useState(accountEmail || "");
    const [code, setCode] = useState("");
    const [sent, setSent] = useState(false);
    const [remaining, setRemaining] = useState(0);
    const [deadline, setDeadline] = useState(0);
    const [pending, setPending] = useState("");
    const [error, setError] = useState("");
    const input = useRef(null);
    const request = useRef(null);
    const signup = purpose === "signup";
    const address = email.trim().toLowerCase();
    const title = sent ? "Check your email" : signup ? "Create your account" : "Forgot your password?";
    const minutes = signup ? 30 : 15;

    useEffect(() => () => request.current?.abort(), []);
    useEffect(() => {
        if (!deadline) return;
        const tick = () => {
            const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            setRemaining(left);
            if (!left) clearInterval(timer);
        };
        const timer = setInterval(tick, 1000);
        document.addEventListener("visibilitychange", tick);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", tick);
        };
    }, [deadline]);

    async function run(step) {
        if (request.current || (step === "start" && remaining > 0)) return;
        const controller = new AbortController();
        request.current = controller;
        setPending(step);
        setError("");
        try {
            const body = purpose === "change" ? {} : { email: address };
            if (step === "verify") body.code = code;
            const data = await emailRequest(purpose, step, body, controller.signal);
            if (controller.signal.aborted) return;
            if (step === "verify") {
                onVerified({ email: address, token: data.token, id: data.id });
            } else {
                setSent(true);
                setCode("");
                setRemaining(60);
                setDeadline(Date.now() + 60_000);
                requestAnimationFrame(() => input.current?.focus());
            }
        } catch (err) {
            if (controller.signal.aborted) return;
            setError(err.message || "Check your connection and try again.");
            if (step === "verify") requestAnimationFrame(() => input.current?.select());
        } finally {
            request.current = null;
            setPending("");
        }
    }

    return <>
        {!accountEmail && <h1>{title}</h1>}
        <form className="email-code-form" onSubmit={event => {
            event.preventDefault();
            void run(sent ? "verify" : "start");
        }}>
            {sent ? <>
                <div className="code-recipient" role="status">
                    <MailCheck size={22} aria-hidden="true"/>
                    <div>Enter the six-digit code sent to <strong>{address}</strong></div>
                </div>
                <label>
                    Verification code
                    <input ref={input} name="code" type="text" autoComplete="one-time-code"
                        inputMode="numeric" pattern="[0-9]{6}" placeholder="000000" required
                        value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                        readOnly={Boolean(pending)} aria-describedby="code-expiry" />
                </label>
                <small id="code-expiry">Use the latest code within {minutes} minutes. Check spam if it hasn’t arrived.</small>
            </> : accountEmail ? (
                <p>First, verify your email. We’ll send a six-digit code to <strong>{accountEmail}</strong>.</p>
            ) : <>
                <p>{signup ? "Verify your email before choosing a username and password." :
                    "We’ll send a six-digit code if this email belongs to a verified account."}</p>
                <label>Email address
                    <span className="auth-input">
                        <Mail size={16} aria-hidden="true"/>
                        <input type="email" name="email" autoComplete="email" required placeholder="you@example.com"
                            maxLength={254} value={email} onChange={e => setEmail(e.target.value)} readOnly={Boolean(pending)} />
                    </span>
                </label>
            </>}
            {error && <div role="alert">{error}</div>}
            <button className="code-primary" type="submit" disabled={Boolean(pending) || (sent && code.length !== 6)}>
                {pending === "start" ? "Sending…" : pending ? "Verifying…" : sent ? "Verify code" : "Send code"}
            </button>
            {sent && <div className="code-options">
                <button type="button" disabled={Boolean(pending) || remaining > 0} onClick={() => run("start")}>
                    {remaining ? "Resend in " + remaining + "s" : "Resend code"}
                </button>
                {!accountEmail && <button type="button" disabled={Boolean(pending)} onClick={() => {
                    setSent(false); setError(""); setCode(""); setRemaining(0); setDeadline(0);
                }}>Change email</button>}
            </div>}
        </form>
        {!sent && children}
    </>;
}

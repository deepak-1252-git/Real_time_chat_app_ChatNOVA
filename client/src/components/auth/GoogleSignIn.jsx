import { android, nativeSession } from "../../android/bridge";
import { useEffect, useRef, useState } from "react";
import { beginGoogle } from "../../auth/webSession";
import "../../styles/google-signin.css";

let loading;
function googleSDK() {
    if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
    if (!loading) {
        loading = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            const timer = window.setTimeout(fail, 12000);
            function fail() {
                clearTimeout(timer);
                script.onload = script.onerror = null;
                script.remove();
                loading = null;
                reject(new Error("Couldn’t load Google sign-in. Check your connection or browser settings."));
            }
            script.src = "https://accounts.google.com/gsi/client";
            script.async = true;
            script.onload = () => {
                if (!window.google?.accounts?.id) return fail();
                clearTimeout(timer);
                resolve(window.google.accounts.id);
            };
            script.onerror = fail;
            document.head.appendChild(script);
        });
    }
    return loading;
}

export default function GoogleSignIn(props) {
    return android ? <AndroidGoogle {...props} /> : <BrowserGoogle {...props} />;
}

function AndroidGoogle({ onCredential, disabled, begin = beginGoogle }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function choose() {
        setBusy(true);
        setError("");
        try {
            const { clientId, nonce } = await begin();
            const { credential } = await nativeSession.google({ clientId, nonce });
            await onCredential(credential);
        } catch (err) {
            setError(err.message || "Google sign-in was cancelled.");
        } finally {
            setBusy(false);
        }
    }
    return <div className="google-signin">
        {begin === beginGoogle && <div className="auth-or">or</div>}
        <button type="button" disabled={disabled || busy} onClick={choose}>
            {busy ? "Waiting for Google…" : begin === beginGoogle ? "Continue with Google" : "Verify with Google"}
        </button>
        {error && <p role="alert">{error}</p>}
        {begin === beginGoogle && <small>New here? Continuing creates a ChatNOVA account and accepts the Terms &amp; Conditions.</small>}
    </div>;
}

function BrowserGoogle({ onCredential, disabled = false, begin = beginGoogle }) {
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState("");
    const [ready, setReady] = useState(false);
    const button = useRef(null);
    const handler = useRef(null);
    useEffect(() => {
        handler.current = disabled ? null : onCredential;
    }, [onCredential, disabled]);

    useEffect(() => {
        let active = true;
        let submitted = false;
        let timer, observer;
        const element = button.current;
        async function mount() {
            const google = await googleSDK();
            if (!active) return;
            const { clientId, nonce } = await begin();
            if (!active) return;
            if (!clientId || !nonce) throw new Error("Google sign-in is unavailable.");
            google.initialize({
                client_id: clientId, nonce, auto_select: false,
                callback: async (reply) => {
                    if (!active || submitted || !handler.current || !reply?.credential) return;
                    submitted = true;
                    clearTimeout(timer);
                    try {
                        await handler.current(reply.credential);
                    } finally {
                        // A rejected login also needs a fresh one-use challenge.
                        if (active) setAttempt(value => value + 1);
                    }
                }
            });
            let width;
            function render() {
                const next = Math.min(400, Math.floor(element.getBoundingClientRect().width));
                if (!active || submitted || !next || next === width) return;
                width = next;
                element.replaceChildren();
                google.renderButton(element, {
                    type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", width
                });
            }
            render();
            if (window.ResizeObserver) {
                observer = new ResizeObserver(render);
                observer.observe(element);
            }
            setReady(true);
            timer = window.setTimeout(() => {
                if (active) setError("Google verification expired. Try again to get a fresh button.");
            }, 10 * 60_000);
        }
        mount().catch(err => {
            if (active) setError(err.message || "Couldn’t start Google sign-in.");
        });
        return () => {
            active = false;
            clearTimeout(timer);
            observer?.disconnect();
            element.replaceChildren();
        };
    }, [begin, attempt]);

    return (
        <div className="google-signin">
            {begin === beginGoogle && <div className="auth-or">or</div>}
            <div className="google-button" ref={button} hidden={Boolean(error)} inert={disabled || Boolean(error)} />
            {!ready && !error && <span role="status">Loading Google sign-in…</span>}
            {error && <>
                <p role="alert">{error}</p>
                <button type="button" disabled={disabled} onClick={() => {
                    setError("");
                    setReady(false);
                    setAttempt(value => value + 1);
                }}>Retry Google sign-in</button>
            </>}
            {begin === beginGoogle && !error && <small>New here? By continuing with Google, you create an account and agree to the Terms &amp; Conditions.</small>}
        </div>
    );
}

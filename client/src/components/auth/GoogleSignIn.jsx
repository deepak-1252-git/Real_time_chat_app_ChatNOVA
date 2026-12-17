import { useEffect, useRef, useState } from "react";
import { beginGoogle } from "../../auth/webSession";

let loading;
function googleSDK() {
    if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
    if (!loading)
        loading = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "https://accounts.google.com/gsi/client";
            script.async = true;
            script.onload = () => resolve(window.google.accounts.id);
            script.onerror = () => {
                script.remove();
                loading = null;
                reject(new Error("Google sign-in could not load."));
            };
            document.head.appendChild(script);
        });
    return loading;
}

export default function GoogleSignIn({ onCredential }) {
    const [active, setActive] = useState(false);
    const [error, setError] = useState("");
    const button = useRef(null);
    const handler = useRef(onCredential);
    useEffect(() => {
        handler.current = onCredential;
    }, [onCredential]);
    useEffect(() => {
        if (!active) return;
        let current = true;
        Promise.all([googleSDK(), beginGoogle()])
            .then(([google, { clientId, nonce }]) => {
                if (!current) return;
                google.initialize({
                    client_id: clientId,
                    nonce,
                    callback: (reply) => {
                        if (!current) return;
                        setActive(false);
                        handler.current(reply.credential);
                    }
                });
                google.renderButton(button.current, {
                    type: "standard",
                    theme: "outline",
                    size: "large",
                    shape: "pill"
                });
            })
            .catch((err) => {
                if (current) {
                    setActive(false);
                    setError(err.message);
                }
            });
        return () => {
            current = false;
        };
    }, [active]);
    return (
        <div className="google-signin">
            <div className="auth-or">or continue with</div>
            {active ? (
                <div ref={button} aria-label="Google account sign-in" />
            ) : (
                <button
                    type="button"
                    onClick={() => {
                        setError("");
                        setActive(true);
                    }}
                >
                    <b>G</b> Continue with Google
                </button>
            )}
            {error && <p role="alert">{error}</p>}
        </div>
    );
}

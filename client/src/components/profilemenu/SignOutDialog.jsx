import { useDialogBack } from "../../hooks/useMobileBack";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { signOut } from "../../auth/webSession";
import socket from "../../socket";

export default function SignOutDialog({ onClose }) {
    const dialog = useRef(null);
    useDialogBack(dialog);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const navigate = useNavigate();
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => el.close();
    }, []);
    async function submit() {
        setBusy(true);
        try {
            await signOut();
            socket.disconnect();
            navigate("/login", { replace: true });
        } catch {
            setBusy(false);
            setError("Sign-out failed. Check your connection and try again.");
        }
    }
    return (
        <dialog
            className="nova-dialog"
            ref={dialog}
            aria-labelledby="signout-title"
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) onClose();
            }}
        >
            <h2 id="signout-title">Sign out of ChatNOVA?</h2>
            <p>You can sign in again to return to your conversations.</p>
            {error && <p role="alert">{error}</p>}
            <footer>
                <button disabled={busy} onClick={onClose}>
                    Cancel
                </button>
                <button disabled={busy} className="danger" onClick={submit}>
                    {busy ? "Signing out…" : "Sign out"}
                </button>
            </footer>
        </dialog>
    );
}

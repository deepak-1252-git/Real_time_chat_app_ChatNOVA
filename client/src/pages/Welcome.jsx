import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { RotateCcw } from "lucide-react";
import AuthShell, { NovaWord } from "../components/auth/AuthShell";
import { getAccess } from "../auth/webSession";

export default function Welcome() {
    const [replay, setReplay] = useState(0);
    const navigate = useNavigate();
    useEffect(() => {
        let active = true;
        if (localStorage.getItem("user") || localStorage.getItem("token")) {
            getAccess()
                .then((entry) => {
                    if (active && entry) navigate("/chat", { replace: true });
                })
                .catch(() => {});
        }
        return () => {
            active = false;
        };
    }, [navigate]);
    return (
        <AuthShell>
            <section className="welcome-pane">
                <div className="welcome-tools">
                    <span>Private · 24h</span>
                    <button onClick={() => setReplay((n) => n + 1)}>
                        <RotateCcw size={13} /> Replay
                    </button>
                </div>
                <div className="welcome-center" key={replay}>
                    <NovaWord />
                    <h1 className="chatnova-sub">ChatNOVA</h1>
                    <p>Fast, private real-time chats, groups &amp; stories.</p>
                </div>
                <div className="welcome-actions">
                    <Link className="welcome-create" to="/register">
                        Create free account
                    </Link>
                    <Link className="welcome-signin" to="/login">
                        Sign in
                    </Link>
                    <Link className="preview-link" to="/preview">
                        Explore instant preview →
                    </Link>
                </div>
            </section>
        </AuthShell>
    );
}

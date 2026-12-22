import { Link } from "react-router-dom";
import { Clock3, Users } from "lucide-react";
import "../../styles/nova-auth.css";
import "../../styles/nova-motion.css";

export function NovaWord() {
    return (
        <span className="nova-word" aria-label="NOVA" role="img">
            <span className="nova-flash" />
            <span className="nova-n">N</span>
            <span className="big-o-wrap">
                <svg viewBox="0 0 64 76" fill="none" aria-hidden="true">
                    <path d="M32 24V10" stroke="#6ee7b7" strokeWidth="3.5" strokeLinecap="round" />
                    <circle cx="32" cy="8" r="4.5" fill="#34d399" />
                    <circle cx="32" cy="46" r="24" fill="white" />
                    <g className="big-o-visor">
                        <rect x="14" y="36" width="36" height="19" rx="9.5" fill="#082920" />
                        <g className="big-o-eyes">
                            <circle cx="24.5" cy="45.5" r="3.6" fill="#34d399" />
                            <circle cx="39.5" cy="45.5" r="3.6" fill="#34d399" />
                        </g>
                    </g>
                </svg>
            </span>
            <span className="nova-v">V</span>
            <span className="nova-a">A</span>
        </span>
    );
}

export default function AuthShell({ children }) {
    return (
        <main className="nova-auth">
            <header className="auth-top">
                <Link to="/login">
                    <b>N</b>ChatNOVA
                </Link>
            </header>
            <div className="auth-stage">
                <div className="auth-shell">
                    <aside className="brand-hero">
                        <div className="brand-middle">
                            <NovaWord />
                            <p>
                                Share voice notes with friends, start a private group or catch up on your feed.
                            </p>
                            <div className="hero-feature">
                                <Clock3 />
                                <div>
                                    <strong>24h Disappearing Chats</strong>
                                    <span>Messages expire after 24 hours</span>
                                </div>
                            </div>
                            <div className="hero-feature">
                                <Users />
                                <div>
                                    <strong>Private Groups &amp; Connections</strong>
                                    <span>Approve who connects with you</span>
                                </div>
                            </div>
                        </div>
                    </aside>
                    {children}
                </div>
            </div>
        </main>
    );
}

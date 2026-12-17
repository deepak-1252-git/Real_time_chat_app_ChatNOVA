import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Clock3, Moon, Sun, Users } from "lucide-react";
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

export function AuthNav({ back = "/" }) {
    return (
        <div className="auth-nav">
            {back && (
                <Link to={back}>
                    <ArrowLeft size={16} /> Back
                </Link>
            )}
            <span>
                <i /> ChatNOVA
            </span>
        </div>
    );
}

export default function AuthShell({ children }) {
    const [theme, setTheme] = useState(() => document.body.dataset.chatnovaTheme || "light");
    function changeTheme() {
        const next = theme === "light" ? "dark" : "light";
        document.body.dataset.chatnovaTheme = next;
        localStorage.setItem("chatnova_theme", next);
        setTheme(next);
    }
    return (
        <main className="nova-auth">
            <header className="auth-top">
                <Link to="/">
                    <b>N</b>ChatNOVA
                </Link>
                <button
                    onClick={changeTheme}
                    aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
                >
                    {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}{" "}
                    {theme === "light" ? "Dark" : "Light"}
                </button>
            </header>
            <div className="auth-stage">
                <div className="auth-shell">
                    <aside className="brand-hero">
                        <div className="brand-lock">
                            <b>N</b>ChatNOVA
                        </div>
                        <div className="brand-middle">
                            <NovaWord />
                            <p className="chatnova-sub">ChatNOVA</p>
                            <p>
                                24-hour disappearing messages, invite-only private groups, voice notes, and a
                                calm social feed — built for speed.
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
                                    <strong>Private Groups &amp; Follows</strong>
                                    <span>Approve who connects with you</span>
                                </div>
                            </div>
                        </div>
                        <small>ChatNOVA · Built for real-time conversations</small>
                    </aside>
                    {children}
                </div>
            </div>
        </main>
    );
}

import { useEffect, useState } from "react";
import {
    Bell,
    Compass,
    LogOut,
    MessageSquare,
    Settings,
    ShieldCheck,
    UserCircle,
    Users,
    MoonIcon,
    SunDimIcon
} from "lucide-react";
import Avatar from "../globalcomp/Avatar";

const main = [
    ["inbox", "Inbox", MessageSquare],
    ["feed", "Social feed", Compass],
    ["groups", "Private groups", Users]
];

export default function ProfileMenu({ user, onOpen, active, unread, activityUnread = 0, connected }) {
    const [theme, setTheme] = useState(() => {
        if (typeof window !== "undefined") {
            return localStorage.getItem("chatnova_theme") || "light";
        }
        return "light";
    });

    useEffect(() => {
        localStorage.setItem("chatnova_theme", theme);
        document.body.setAttribute("data-chatnova-theme", theme);
        document.body.classList.toggle("dark", theme === "dark");
    }, [theme]);

    const toggleTheme = () => {
        setTheme((prev) => (prev === "dark" ? "light" : "dark"));
    };

    function action([name, label, Icon]) {
        const hasDot = name === "activity" && activityUnread > 0;
        return (
            <button
                type="button"
                key={name}
                className={"nav-action nav-" + name}
                aria-label={hasDot ? `${label} (${activityUnread} unread)` : label}
                aria-current={active === name ? "page" : undefined}
                title={label}
                onClick={(e) => onOpen(name, e.currentTarget)}
            >
                <Icon size={21} />
                {name === "inbox" && unread > 0 && <span className="nav-count">{Math.min(99, unread)}</span>}
                {hasDot && <span className="nav-dot" aria-hidden="true" />}
            </button>
        );
    }
    return (
        <nav aria-label="Main navigation" className="nova-rail">
            <button
                type="button"
                className="nav-self"
                onClick={(e) => onOpen("profile", e.currentTarget)}
                title="Your profile"
            >
                <Avatar src={user.profilePicture} name={user.username} size={40} isOnline={connected} />
                <span>{user.username}</span>
            </button>
            <div className="nav-main">
                {main.map(action)}
                {action(["profile", "Your profile", UserCircle])}
            </div>
            <div className="nav-tools">
                <button
                    type="button"
                    className="nav-action nav-theme"
                    aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                    title={theme === "dark" ? "Light mode" : "Dark mode"}
                    onClick={toggleTheme}
                >
                    {theme === "light" ? <SunDimIcon size={21} /> : <MoonIcon size={21} />}
                </button>
                {action(["activity", "Activity", Bell])}
                {action(["settings", "Settings", Settings])}
                {user.canReviewMessages && action(["review", "Report review", ShieldCheck])}
                {action(["logout", "Sign out", LogOut])}
            </div>
        </nav>
    );
}

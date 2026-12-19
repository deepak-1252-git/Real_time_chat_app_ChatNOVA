import { usePhone } from "../../hooks/useMobileBack";
import { useEffect, useState } from "react";
import {
    Bell,
    Camera,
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

const tabs = [
    ["inbox", "Chats", MessageSquare],
    ["feed", "Feed", Compass],
    ["camera", "Camera", Camera],
    ["activity", "Activity", Bell],
    ["profile", "Profile", UserCircle]
];

const main = [
    ["inbox", "Inbox", MessageSquare],
    ["feed", "Social feed", Compass],
    ["camera", "Camera", Camera],
    ["groups", "Private groups", Users],
    ["profile", "Your profile", UserCircle]
];

export default function ProfileMenu({ user, onOpen, active, unread, activityUnread = 0, connected }) {
    const phone = usePhone();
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
                aria-haspopup={name === "camera" ? "dialog" : undefined}
                aria-current={active === name ? "page" : undefined}
                title={label}
                onClick={(e) => onOpen(name, e.currentTarget)}
            >
                <Icon size={21} />
                {phone && <span className="nav-label">{label}</span>}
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
                {(phone ? tabs : main).map(action)}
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
                {!phone && action(["activity", "Activity", Bell])}
                {action(["settings", "Settings", Settings])}
                {user.canReviewMessages && action(["review", "Report review", ShieldCheck])}
                {action(["logout", "Sign out", LogOut])}
            </div>
        </nav>
    );
}

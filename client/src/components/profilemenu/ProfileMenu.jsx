import {
    Bell,
    Compass,
    LogOut,
    MessageSquare,
    Settings,
    ShieldCheck,
    UserCircle,
    Users
} from "lucide-react";
import Avatar from "../globalcomp/Avatar";

const main = [
    ["inbox", "Inbox", MessageSquare],
    ["feed", "Social feed", Compass],
    ["groups", "Private groups", Users]
];

export default function ProfileMenu({ user, onOpen, active, unread, activityUnread = 0, connected }) {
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
                {action(["activity", "Activity", Bell])}
                {action(["settings", "Settings", Settings])}
                {user.canReviewMessages && action(["review", "Report review", ShieldCheck])}
                {action(["logout", "Sign out", LogOut])}
            </div>
        </nav>
    );
}

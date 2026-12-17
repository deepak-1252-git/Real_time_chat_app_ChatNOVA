import {
    Bell,
    Compass,
    LogOut,
    MessageSquare,
    Settings,
    ShieldCheck,
    UserCircle,
    UserPlus,
    Users
} from "lucide-react";
import Avatar from "../globalcomp/Avatar";

const main = [
    ["inbox", "Inbox", MessageSquare],
    ["feed", "Social feed", Compass],
    ["groups", "Private groups", Users],
    ["follows", "Follows and requests", UserPlus]
];

export default function ProfileMenu({ user, onOpen, active, unread, connected }) {
    function action([name, label, Icon]) {
        return (
            <button
                type="button"
                key={name}
                className={"nav-action nav-" + name}
                aria-label={label}
                aria-current={active === name ? "page" : undefined}
                title={label}
                onClick={(e) => onOpen(name, e.currentTarget)}
            >
                <Icon size={21} />
                {name === "inbox" && unread > 0 && <span className="nav-count">{Math.min(99, unread)}</span>}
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

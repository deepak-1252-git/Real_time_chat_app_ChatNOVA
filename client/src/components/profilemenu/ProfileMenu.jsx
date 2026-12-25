import { slots } from "../../hooks/inboxGestures";
import { usePhone } from "../../hooks/useMobileBack";
import {
    Bell,
    Camera,
    Compass,
    MessageSquare,
    Settings,
    UserCircle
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
    ["profile", "Your profile", UserCircle]
];

export default function ProfileMenu({ user, onOpen, active, unread, activityUnread = 0, connected }) {
    const phone = usePhone();
    function action([name, label, Icon]) {
        const count = name === "activity" ? activityUnread : name === "inbox" ? unread : 0;
        return (
            <button
                type="button"
                key={name}
                className={"nav-action nav-" + name}
                aria-label={count > 0 ? label + " (" + count + " unread)" : label}
                aria-haspopup={name === "camera" ? "dialog" : undefined}
                aria-current={active === name ? "page" : undefined}
                title={label}
                onClick={(e) => onOpen(name, e.currentTarget)}
            >
                <Icon size={21} />
                {count > 0 && <span className="nav-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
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
            <div className="nav-main" style={phone ? { "--nav-slot": slots[active] ?? 0 } : undefined}>
                {phone && <span className="nav-cursor" aria-hidden="true" />}
                {(phone ? tabs : main).map(action)}
            </div>
            <div className="nav-tools">
                {!phone && action(["activity", "Activity", Bell])}
                {action(["settings", "Settings", Settings])}
            </div>
        </nav>
    );
}

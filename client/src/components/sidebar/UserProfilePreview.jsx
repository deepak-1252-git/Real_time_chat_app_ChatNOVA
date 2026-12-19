import { useMobileBack } from "../../hooks/useMobileBack";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, MessageCircle, UserRound, Clock } from "lucide-react";
import MuteAlerts from "../profilemenu/MuteAlerts";
import ProfileSafety from "../safety/ProfileSafety";
import Avatar from "../globalcomp/Avatar";
import FormatLastSeen from "../globalcomp/LastSeen";

function UserProfilePreview({
    user,
    isOnline,
    onClose,
    onMessage,
    onViewProfile
}) {
    const dialog = useRef(null);
    useMobileBack(Boolean(user), onClose);
    const close = useRef(onClose);
    useEffect(() => { close.current = onClose; }, [onClose]);
    useEffect(() => {
        const trigger = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        dialog.current?.querySelector("button")?.focus();
        function handleKey(event) {
            if (event.key === "Escape") { close.current?.(); return; }
            if (event.key !== "Tab") return;
            const items = dialog.current?.querySelectorAll("button:not(:disabled), select:not(:disabled), textarea:not(:disabled)");
            if (!items?.length) return;
            if (event.shiftKey && document.activeElement === items[0]) {
                event.preventDefault(); items[items.length - 1].focus();
            } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
                event.preventDefault(); items[0].focus();
            }
        }
        document.addEventListener("keydown", handleKey);
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", handleKey);
            document.body.style.overflow = previousOverflow;
            if (trigger?.isConnected) trigger.focus();
        };
    }, []);

    if (!user) return null;

    return createPortal(
        <div className="profile-modal-backdrop" onClick={e => { e.stopPropagation(); onClose(); }}>

            <div
                ref={dialog} className="profile-modal"
                role="dialog"
                aria-modal="true"
                aria-label={`${user.username}'s profile`}
                onClick={(e) => e.stopPropagation()}
            >

                <button
                    className="profile-modal-close"
                    onClick={onClose}
                    aria-label="Close profile"
                >
                    <X size={21} />
                </button>


                <div className="profile-cover">
                    <div className="profile-cover-overlay" />
                </div>

                <div className="profile-main">

                    <div className="profile-avatar-wrapper">
                        <Avatar
                            src={user.profilePicture}
                            name={user.username}
                            size={112}
                            className="profile-large-avatar"
                            isOnline={isOnline}
                        />
                    </div>

                    <h2 className="profile-username">
                        {user.username}
                    </h2>

                    {user.bio && (
                        <p className="profile-bio">{user.bio}</p>
                    )}

                    {!isOnline && user.lastSeen && (
                        <p className="profile-last-seen">
                            <Clock size={14} />
                            {FormatLastSeen(user.lastSeen)}
                        </p>
                    )}

                    {/* Actions */}
                    <div className="profile-actions">

                        {onMessage && <button
                            className="profile-action-primary"
                            onClick={() => {
                                onClose();
                                onMessage?.();
                            }}
                        >
                            <MessageCircle size={17} />
                            Message
                        </button>}

                        {onViewProfile && <button
                            className="profile-action-secondary"
                            onClick={() => onViewProfile(user)}
                        >
                            <UserRound size={17} />
                            View Profile
                        </button>}

                    </div>
                    <MuteAlerts key={"mute-" + user.userId} peer={user.userId} />
                    <ProfileSafety key={user.userId} user={user} onClose={onClose} />

                </div>

            </div>

        </div>,
        document.body
    );
}

export default UserProfilePreview;
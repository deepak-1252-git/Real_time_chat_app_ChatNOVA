import { sharedPostPath } from "../../auth/postLinks";
import { useState } from "react";
import Avatar from "../globalcomp/Avatar";
import FormatLastSeen from "../globalcomp/LastSeen";
import UserProfilePreview from "./UserProfilePreview";

function UserItem({
    user,
    isOnline,
    isSelected,
    lastMessage,
    unreadCount,
    onClick,
    isTyping,
    actions = [],
    onViewProfile
}) {
    const [showPreview, setShowPreview] = useState(false);
 
    const formatTime = (date) => {
        if (!date) {
            return "";
        }
        return new Date(date).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
        });
    };

    const handleAvatarClick = (event) => {
        event.stopPropagation();

        if (showPreview) {
            setShowPreview(false);
            return;
        }
 
        setShowPreview(true);
    };

    return (
        <div className={`user-item ${isSelected ? "selected" : ""} ${onClick ? "user-item-clickable" : ""}`}
            onClick={onClick}>
            <button
                type="button"
                className="user-avatar-trigger"
                onClick={handleAvatarClick}
                aria-label={`View ${user.username}'s profile preview`}
            >
                <Avatar
                    src={user.profilePicture}
                    name={user.username}
                    className="user-avatar"
                    size={45}
                    isOnline={isOnline}
                />
            </button>
            <div className="user-info">

                <div className="user-top-row">
                    <h4>{onClick ? <button type="button" className="contact-name" aria-label={`Open chat with ${user.username}`}
                        onClick={event => { event.stopPropagation(); onClick(); }}>{user.username}</button> : user.username}</h4>
                    <span className="last-time">
                        {formatTime(lastMessage?.createdAt)}
                    </span>
                </div>

                <div className="user-bottom-row">
                    <span className="last-message">
                        {isTyping ?
                            <span className="typing-indicator">typing...</span>
                            : sharedPostPath(lastMessage?.message) ? "Shared a post" : lastMessage?.message || "Start a conversation"}
                    </span>
                    {unreadCount > 0 && (
                        <span className="unread-badge">
                            {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                    )}
                </div>

                <div className="user-presence-meta">
                    {isOnline ?
                        <span className="user-bio-preview" title={user.bio}>{user.bio}</span>
                        :
                        <span className="user-presence-label">
                            {FormatLastSeen(user.lastSeen)}
                        </span>
                    }

                </div>

                {
                    actions.length > 0 && <div className="connection-actions">
                        {actions.map((action, index) =>
                            <button
                                key={`${action.label}-${index}`}
                                type="button" title={action.title}
                                disabled={action.disabled}
                                className={`connection-action ${action.kind || "subtle"}`}
                                onClick={(event) => { event.stopPropagation(); action.onClick?.(); }}>
                                {action.label}
                            </button>)}
                    </div>
                }
            </div>
            
            {showPreview && (
                <UserProfilePreview
                    user={user}
                    isOnline={isOnline}
                    onClose={() => setShowPreview(false)}
                    onMessage={onClick}
                    onViewProfile={onViewProfile && (() => { setShowPreview(false); onViewProfile(user); })}
                />
            )}
        </div>
    );
}

export default UserItem;
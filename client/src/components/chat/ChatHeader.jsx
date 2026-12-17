import { useEffect, useRef } from "react";
import Avatar from "../globalcomp/Avatar";
import { ArrowLeftIcon, Phone, Video, PanelRight } from "lucide-react"
import FormatLastSeen from "../globalcomp/LastSeen";

function ChatHeader({
    headerUsername,
    profilePicture,
    selectedUser,
    isOnline,
    lastSeen,
    bio,
    isTyping,
    onBack, onInfo, onProfile, infoButton, drawerOpen,
    onAudioCall,
    onVideoCall
}) {

    const heading = useRef(null);
    useEffect(() => {
        if (window.matchMedia("(max-width: 767px)").matches) heading.current?.focus({ preventScroll: true });
    }, [selectedUser]);

    return (
        <header className="chat-header">

            <button
                type="button"
                className="back-button"
                onClick={onBack}
                aria-label="Back to inbox" title="Back to inbox"
            >
                <ArrowLeftIcon />
            </button>

            <div className="chat-user-info">

                <button type="button" className="thread-avatar" aria-label={`View ${headerUsername} profile`} onClick={onProfile}>
                    <Avatar
                        src={profilePicture}
                        name={headerUsername}
                        className="chat-user-avatar"
                        size={44}
                        isOnline={isOnline}
                    />
                </button>

                <div className="chat-user-heading">
                    <h3 tabIndex={-1} ref={heading}>{headerUsername} {isTyping && <span className="typing-indicator">Typing…</span>}</h3>
                    <span className="chat-user-status">
                        {isOnline ? <span className="chat-user-bio" title={bio}>{bio || "Online"}</span> : <span> {FormatLastSeen(lastSeen)} </span>}
                    </span>
                </div>

            </div>

            <div className="chat-actions">

                <button
                    type="button"
                    aria-label="Audio call" title={isOnline ? "Audio Call" : "User is offline"}
                    onClick={onAudioCall}
                    disabled={!isOnline}
                >
                    <Phone size={19} />
                </button>

                <button
                    type="button"
                    aria-label="Video call" title={isOnline ? "Video Call" : "User is offline"}
                    onClick={onVideoCall}
                    disabled={!isOnline}
                >
                    <Video size={20} />
                </button>

                <button
                    aria-label="Contact info" title="Contact info" aria-expanded={drawerOpen} ref={infoButton} onClick={onInfo}
                    type="button"
                >
                    <PanelRight size={18} />
                </button>

            </div>

        </header>
    );
}

export default ChatHeader;
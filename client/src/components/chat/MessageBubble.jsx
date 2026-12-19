import Modal from "../media/Modal";
import { ChatAttachment } from "./ChatPhoto";
import { useRef, useState } from "react";
import { sharedPostPath } from "../../auth/postLinks";
import { Flag, Image, ArrowUpRight } from "lucide-react";
import MessageReportDialog from "../safety/MessageReportDialog";
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

function MessageBubble({ message, isMine, currentUserId, onReact }) {
    const [reportOpen, setReportOpen] = useState(false);
    const [choosing, setChoosing] = useState(false);
    const reportTrigger = useRef(null);
    function closeReport() {
        setReportOpen(false);
        requestAnimationFrame(() => reportTrigger.current?.focus({ preventScroll: true }));
    }
    const shared = sharedPostPath(message.message);
    const reactions = Array.isArray(message.reactions) ? message.reactions : [];
    const groupedReactions = QUICK_REACTIONS.map((emoji) => ({
        emoji,
        users: reactions.filter((reaction) => reaction.emoji === emoji)
    })).filter((group) => group.users.length > 0);

    const options = QUICK_REACTIONS.map(emoji => (
        <button type="button" key={emoji} aria-label={`React ${emoji}`}
            onClick={() => { setChoosing(false); onReact?.(message._id, emoji); }}>
            {emoji}
        </button>
    ));

    return (
        <div data-message-id={message._id} className={`message-row ${isMine ? "mine" : "theirs"}`}>

            {reportOpen && <MessageReportDialog message={message} onClose={closeReport} />}
            <div className="message-tools">

                <div className={`reaction-picker ${isMine ? "mine" : "theirs"}`}>
                    <button
                        type="button"
                        className="reaction-add-button"
                        aria-label="Add reaction"
                        title="Add reaction"
                        onClick={() => { if (window.matchMedia("(width < 768px)").matches) setChoosing(true); }}
                    >
                        ☺
                    </button>

                    <div className="reaction-options">{options}</div>
                    {choosing && <Modal className="reaction-sheet" label="Add reaction" onDismiss={() => setChoosing(false)}>
                        <div>{options}</div>
                    </Modal>}
                </div>

            </div>

            <div className={`message-bubble ${isMine ? "mine" : "theirs"}`}>

                {(message.photo || message.voiceMs) ? <ChatAttachment peer={isMine ? message.receiverId : message.senderId} id={message._id} voiceMs={message.voiceMs} /> : <div className="message-text">
                    {shared ? <a className="shared-post-link" href={shared} target="_blank" rel="noopener noreferrer">
                        <Image size={20} aria-hidden="true" /> View shared post <ArrowUpRight size={16} aria-hidden="true" />
                    </a> : message.message}
                </div>}

                <div className="message-time">
                    {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit"
                    })}

                    {!isMine && <button type="button" ref={reportTrigger} className="message-report-trigger" title="Report message"
                        aria-label="Report message" onClick={() => setReportOpen(true)}><Flag size={15} /></button>}
                    {isMine && (() => {
                        const deliveryState = message.isRead
                            ? "read"
                            : message.isDelivered
                                ? "delivered"
                                : "sent";

                        return (
                            <span
                                className={`message-ticks is-${deliveryState}`}
                                role="img"
                                aria-label={
                                    deliveryState === "read"
                                        ? "Read"
                                        : deliveryState === "delivered"
                                            ? "Delivered"
                                            : "Sent"
                                }
                                title={
                                    deliveryState === "read"
                                        ? "Read"
                                        : deliveryState === "delivered"
                                            ? "Delivered"
                                            : "Sent"
                                }
                            >
                                {deliveryState === "sent" ? "✓" : "✓✓"}
                            </span>
                        );
                    })()}
                </div>

                <div className="message-reactions">
                    {groupedReactions.map(({ emoji, users }) => {
                        const reactedByMe = users.some(
                            (reaction) =>
                                String(reaction.userId || reaction.user) ===
                                String(currentUserId)
                        );

                        return (
                            <button
                                type="button"
                                key={emoji}
                                className={`reaction-chip ${reactedByMe ? "reacted-by-me" : ""}`}
                                onClick={() => onReact?.(message._id, emoji)}
                                aria-label={`${emoji}, ${users.length} reactions`}
                                title={users.map(
                                    (reaction) => reaction.username || "User"
                                ).join(", ")}
                            >
                                {emoji}
                                <span>{users.length}</span>
                            </button>
                        );
                    })}
                </div>

            </div>

        </div>
    );
}

export default MessageBubble;
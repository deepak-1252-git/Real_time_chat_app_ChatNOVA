import { MessagesSquare } from "lucide-react";

export default function EmptyChat({ contact, onChat, onFind, onOpen }) {
    return (
        <div className="empty-chat">
            <div className="empty-symbol">
                <MessagesSquare size={32} />
            </div>
            <h2>Your conversations</h2>
            <p>
                Select a chat from your inbox, spin up a private group, or check out what your connections
                posted today.
            </p>
            <div className="empty-actions">
                <button onClick={contact ? () => onChat(contact.userId) : onFind}>
                    {contact ? "Open " + contact.username + "’s chat" : "Find people"}
                </button>
                <button onClick={(e) => onOpen("groups", e.currentTarget)}>New private group</button>
                <button onClick={(e) => onOpen("feed", e.currentTarget)}>Explore Social Feed</button>
            </div>
        </div>
    );
}

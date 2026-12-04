import { MessagesSquare } from "lucide-react";

export default function EmptyChat() {
    return (
        <div className="empty-chat">
            {/* <div className="auth-logo">
                <img src="favicon.jpg" alt="favicon" className="logo-img" />
            </div> */}
            <div className="empty-symbol">
                <MessagesSquare size={38} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <h2>Your conversations</h2>
            <p>Choose a conversation from your inbox.</p>
        </div>
    );
}

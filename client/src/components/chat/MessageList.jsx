import { useEffect, useRef } from "react";
import MessageBubble from "./MessageBubble";

function MessageList({ messages, currentUserId, onReact, historyState, retryHistory }) {

    const list = useRef(null);
    const follow = useRef(true);
    const last = messages.at(-1);
    useEffect(() => {
        const el = list.current;
        if (el && (follow.current || String(last?.senderId) === String(currentUserId))) {
            el.scrollTop = el.scrollHeight;
        }
    }, [last?._id, currentUserId]);

    return (
        <div className="message-list" ref={list} onScroll={event => {
            const el = event.currentTarget;
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        }}>
            {historyState === "loading" && <p className="thread-status" role="status">Loading conversation…</p>}
            {historyState === "error" && <div className="thread-status" role="alert">Could not load conversation. <button onClick={retryHistory}>Retry</button></div>}
            {messages.length === 0 && historyState === "ready" ? (
                <div className="no-messages">
                    <p>
                        No messages yet.
                    </p>

                    <span>
                        Send the first message.
                    </span>
                </div>

            ) : (

                messages.map((message, index) => {

                    const isMine =
                        String(message.senderId) ===
                        String(currentUserId);

                    return (
                        <MessageBubble
                            key={message._id || index}
                            message={message}
                            isMine={isMine}
                            currentUserId={currentUserId}
                            onReact={onReact}
                        />
                    );

                })

            )}



        </div>
    );
}

export default MessageList;
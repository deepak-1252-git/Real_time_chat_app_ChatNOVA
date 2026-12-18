import { activeChat } from "../cache/events";
import { useEffect, useRef, useState } from "react";
import socket from "../socket";

// Authentication and cached events belong to the protected route layout.
// These listeners are only needed while the chat controls are mounted.
function useChatSocket(userId, { onTyping, onStopTyping, onPresenceUpdated }) {
    const [onlineUsers, setOnlineUsers] = useState([]);
    const activeChatRef = useRef(null);

    useEffect(() => {
        if (!userId) return;
        const connect = () => socket.emit("activeChat", { userId: activeChatRef.current });
        socket.on("connect", connect);
        socket.on("onlineUsers", setOnlineUsers);
        socket.on("user-typing", onTyping);
        socket.on("user-stop-typing", onStopTyping);
        socket.on("presenceUpdated", onPresenceUpdated);
        if (socket.connected) connect();
        return () => {
            socket.off("connect", connect);
            socket.off("onlineUsers", setOnlineUsers);
            socket.off("user-typing", onTyping);
            socket.off("user-stop-typing", onStopTyping);
            socket.off("presenceUpdated", onPresenceUpdated);
            activeChat(null);
            if (socket.connected) socket.emit("activeChat", { userId: null });
        };
    }, [userId, onTyping, onStopTyping, onPresenceUpdated]);

    const emitMessageReaction = (messageId, emoji) => {
        return new Promise((resolve) => {
            if (!socket.connected) {
                resolve({ success: false, message: "Not connected to server" });
                return;
            }

            socket.emit("toggleMessageReaction", { messageId, emoji }, resolve);
        });
    };

    const setActiveChat = (userId) => {
        activeChat(userId);
        activeChatRef.current = userId
            ? String(userId)
            : null;

        socket.emit("activeChat", {
            userId: activeChatRef.current
        });
    };
    const emitTyping = (recipientId) => {
        socket.emit("typing", { recipientId });
    };

    const emitStopTyping = (recipientId) => {
        socket.emit("stop-typing", { recipientId });
    };

    const markMessagesRead = (senderId) => {
        socket.emit("mark-messages-read", { senderId });
    };

    return {
        onlineUsers,
        setActiveChat,

        emitTyping,
        emitStopTyping,
        markMessagesRead,
        emitMessageReaction

    };
}

export default useChatSocket;
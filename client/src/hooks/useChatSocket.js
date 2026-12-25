import { activeChat } from "../cache/events";
import { useEffect, useRef, useState } from "react";
import socket from "../socket";

// Authentication and cached events belong to the protected route layout.
// These listeners are only needed while the chat controls are mounted.
function useChatSocket(userId, { onTyping, onStopTyping, onPresenceUpdated }) {
    const [onlineUsers, setOnlineUsers] = useState([]);
    const activeChatRef = useRef(null);
    const paused = useRef(document.hidden);

    useEffect(() => {
        if (!userId) return;
        function connect() {
            const peer = paused.current ? null : activeChatRef.current;
            activeChat(peer);
            if (!socket.connected) return;
            socket.emit("activeChat", { userId: peer });
            if (peer) socket.emit("mark-messages-read", { senderId: peer });
        }
        function pause() {
            if (paused.current) return;
            paused.current = true;
            connect();
        }
        function resume() {
            if (!paused.current) return;
            paused.current = false;
            connect();
        }
        const visibility = () => document.hidden ? pause() : resume();
        document.addEventListener("visibilitychange", visibility);
        window.addEventListener("chatnova-pause", pause);
        window.addEventListener("chatnova-resume", resume);
        socket.on("connect", connect);
        socket.on("onlineUsers", setOnlineUsers);
        socket.on("user-typing", onTyping);
        socket.on("user-stop-typing", onStopTyping);
        socket.on("presenceUpdated", onPresenceUpdated);
        if (socket.connected) connect();
        return () => {
            document.removeEventListener("visibilitychange", visibility);
            window.removeEventListener("chatnova-pause", pause);
            window.removeEventListener("chatnova-resume", resume);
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

            socket.timeout(10000).emit("toggleMessageReaction", { messageId, emoji },
                (error, result) => resolve(error ? { success: false } : result));
        });
    };

    const setActiveChat = (userId) => {
        activeChat(paused.current ? null : userId);
        activeChatRef.current = userId
            ? String(userId)
            : null;

        if (socket.connected && !paused.current) socket.emit("activeChat", { userId: activeChatRef.current });
    };
    const emitTyping = (recipientId) => {
        if (socket.connected) socket.emit("typing", { recipientId });
    };

    const emitStopTyping = (recipientId) => {
        if (socket.connected) socket.emit("stop-typing", { recipientId });
    };

    const markMessagesRead = (senderId) => {
        if (socket.connected && !paused.current) socket.emit("mark-messages-read", { senderId });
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
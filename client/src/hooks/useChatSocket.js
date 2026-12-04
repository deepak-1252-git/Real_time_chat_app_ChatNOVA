import { bindSocketSession } from "../auth/socketSession";
import { useEffect, useRef, useState, useCallback } from "react";
import socket from "../socket";

function useChatSocket(
    userId,
    {
        onReceiveMessage,
        onMessageSent,


        onTyping,
        onStopTyping,
        onMessagesRead,
        onMessageDelivered,
        onMessagesDelivered,
        onMessageReactionUpdated,
        onPresenceUpdated,
        onConnectionRequestReceived,
        onConnectionAccepted,
        onConnectionRemoved,
        onActionRejected
    } = {}
) {

    const [onlineUsers, setOnlineUsers] = useState([]);
    const activeChatRef = useRef(null);

    const callbacksRef = useRef({
        onReceiveMessage,
        onMessageSent,


        onTyping,
        onStopTyping,
        onMessagesRead,
        onMessageDelivered,
        onMessagesDelivered,
        onMessageReactionUpdated,
        onPresenceUpdated,
        onConnectionRequestReceived,
        onConnectionAccepted,
        onConnectionRemoved,
        onActionRejected
    });

    useEffect(() => {
        callbacksRef.current = {
            ...callbacksRef.current,

            onReceiveMessage,
            onMessageSent,
            onTyping,
            onStopTyping,
            onMessagesRead,
            onMessageDelivered,
            onMessagesDelivered,
            onMessageReactionUpdated,
            onPresenceUpdated,
            onConnectionRequestReceived,
            onConnectionAccepted,
            onConnectionRemoved,
            onActionRejected
        };
    }, [
        onReceiveMessage,
        onMessageSent,
        onTyping,
        onStopTyping,
        onMessagesRead,
        onMessageDelivered,
        onMessagesDelivered,
        onMessageReactionUpdated,
        onPresenceUpdated,
        onConnectionRequestReceived,
        onConnectionAccepted,
        onConnectionRemoved,
        onActionRejected
    ]);

    useEffect(() => {

        if (!userId) {
            return;
        }

        const handleConnect = () => {

            console.log(
                "Socket connected:",
                socket.id
            );

            socket.emit("activeChat", {
                userId: activeChatRef.current
            });
        };

        const handleDisconnect = (reason) => {

            console.log(
                "Socket disconnected:",
                reason
            );
        };

        const handleOnlineUsers = (users) => {

            console.log(
                "Online users updated:",
                users
            );

            setOnlineUsers(users);
        };

        const handleReceiveMessage = (newMessage) => {

            callbacksRef.current.onReceiveMessage?.(newMessage);
        };

        const handleMessageSent = (savedMessage) => {

            callbacksRef.current.onMessageSent?.(savedMessage);

        };

        const handleUserTyping = ({ senderId }) => {
            callbacksRef.current.onTyping?.({ senderId });
        };

        const handleUserStopTyping = ({ senderId }) => {
            callbacksRef.current.onStopTyping?.({ senderId });
        };

        const handleMessagesRead = ({ readerId }) => {
            callbacksRef.current.onMessagesRead?.({ readerId });
        };

        const handleMessageDelivered = (data) => {
            callbacksRef.current.onMessageDelivered?.(data);
        };

        const handleMessagesDelivered = (data) => {
            callbacksRef.current.onMessagesDelivered?.(data);
        };

        const handleMessageReactionUpdated = (data) => {
            callbacksRef.current.onMessageReactionUpdated?.(data);
        };

        const handlePresenceUpdated = (data) => {
            callbacksRef.current.onPresenceUpdated?.(data);
        };

        const handleConnectionRequestReceived = (data) => callbacksRef.current.onConnectionRequestReceived?.(data);
        const handleConnectionAccepted = (data) => callbacksRef.current.onConnectionAccepted?.(data);
        const handleConnectionRemoved = (data) => callbacksRef.current.onConnectionRemoved?.(data);
        const handleActionRejected = (data) => callbacksRef.current.onActionRejected?.(data);

        const unbindSession = bindSocketSession(socket);
        socket.on("connect", handleConnect);

        socket.on("disconnect", handleDisconnect);

        socket.on("onlineUsers", handleOnlineUsers);

        socket.on("receiveMessage", handleReceiveMessage);

        socket.on("messageSent", handleMessageSent);

        socket.on("user-typing", handleUserTyping);
        socket.on("user-stop-typing", handleUserStopTyping);
        socket.on("messages-read", handleMessagesRead);
        socket.on("messageDelivered", handleMessageDelivered);
        socket.on("messagesDelivered", handleMessagesDelivered);
        socket.on("messageReactionUpdated", handleMessageReactionUpdated);
        socket.on("presenceUpdated", handlePresenceUpdated);
        socket.on("connectionRequestReceived", handleConnectionRequestReceived);
        socket.on("connectionAccepted", handleConnectionAccepted);
        socket.on("connectionRemoved", handleConnectionRemoved);
        socket.on("actionRejected", handleActionRejected);

        // Connect only after the current login token has been attached.
        if (!socket.connected) socket.connect();
        else handleConnect();

        return () => {

            socket.off("connect", handleConnect);

            socket.off("disconnect", handleDisconnect);

            socket.off("onlineUsers", handleOnlineUsers);

            socket.off("receiveMessage", handleReceiveMessage);

            socket.off("messageSent", handleMessageSent);

            socket.off("user-typing", handleUserTyping);
            socket.off("user-stop-typing", handleUserStopTyping);
            socket.off("messages-read", handleMessagesRead);
            socket.off("messageDelivered", handleMessageDelivered);
            socket.off("messagesDelivered", handleMessagesDelivered);
            socket.off("messageReactionUpdated", handleMessageReactionUpdated);
            socket.off("presenceUpdated", handlePresenceUpdated);
            socket.off("connectionRequestReceived", handleConnectionRequestReceived);
            socket.off("connectionAccepted", handleConnectionAccepted);
            socket.off("connectionRemoved", handleConnectionRemoved);
            socket.off("actionRejected", handleActionRejected);
            unbindSession();
            // This hook owns the authenticated socket lifecycle.
            socket.disconnect();

        };

    }, [userId]);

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
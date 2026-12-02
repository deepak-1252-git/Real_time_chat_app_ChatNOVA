import { authFetch } from "../auth/webSession";
import socket from "../socket";
import useChatSocket from "../hooks/useChatSocket";
import useWebRTC from "../hooks/useWebRTC";
import useConnections from "../hooks/useConnections";
import useDiscoverUsers from "../hooks/useDiscoverUsers";

import ProfileMenu from "../components/profilemenu/ProfileMenu";
import Sidebar from "../components/sidebar/Sidebar";
import ChatWindow from "../components/chat/ChatWindow";
import CallingOverlay from "../components/calls/CallingOverlay";
import IncomingCallOverlay from "../components/calls/IncomingCallOverlay";
import ConnectedCallOverlay from "../components/calls/ConnectedCallOverlay";
import VideoCall from "../components/calls/VideoCall";

import "../styles/chat.css";
import "../styles/profilemenu.css";
import "../styles/sidebar.css";
import "../styles/calls.css";
import "../styles/globalcom.css";
import "../styles/variables.css";
import "../styles/inbox.css";

import { playNotificationSound } from "../utils/notificationSounds";


import { useCallback, useEffect, useRef, useState } from "react";

function Chat() {
    const [selectedUser, setSelectedUser] = useState(null);
    const [activeTab, setActiveTab] = useState("meet");
    const [actionError, setActionError] = useState("");
    const [drafts, setDrafts] = useState({});
    const [inboxQuery, setInboxQuery] = useState("");
    const [summaryError, setSummaryError] = useState("");
    const [summaryRetry, setSummaryRetry] = useState(0);
    const [historyState, setHistoryState] = useState("ready");
    const [historyRetry, setHistoryRetry] = useState(0);
    const activePeer = useRef(null);
    const inboxRevision = useRef(0);
    const message = drafts[selectedUser] || "";
    const setMessage = text => setDrafts(previous => ({ ...previous, [selectedUser]: text }));
    const forgetPeer = id => {
        const omit = current => {
            const next = { ...current };
            delete next[id];
            return next;
        };
        inboxRevision.current++;
        setDrafts(omit);
        setLastMessages(omit);
        setUnreadCounts(omit);
    };
    const [messages, setMessages] = useState([]);
    const [lastMessages, setLastMessages] = useState({});
    const [unreadCounts, setUnreadCounts] = useState({});
    const [showChat, setShowChat] = useState(false);
    const [typingUsers, setTypingUsers] = useState({});
    const [presenceByUser, setPresenceByUser] = useState({});
    const [discoverQuery, setDiscoverQuery] = useState("");

    const [connected, setConnected] = useState(socket.connected);
    const remoteAudioRef = useRef(null);
    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);

    // ---------------------------------------------------------
    const storedUser = localStorage.getItem("user");
    const user = storedUser ? JSON.parse(storedUser) : null;

    const handleConnectionRequestNotification = useCallback(() => {
        const enabled = localStorage.getItem("chatnova_notification_sound") !== "false";
        const selectedSound = localStorage.getItem("chatnova_notification_sound_type") || "default";
        if (enabled) playNotificationSound(selectedSound);
    }, []);

    useEffect(() => {
        const savedTheme = localStorage.getItem("chatnova_theme") || "light";
        document.body.setAttribute("data-chatnova-theme", savedTheme);
    }, []);

    useEffect(() => {
        const update = () => setConnected(socket.connected);
        socket.on("connect", update);
        socket.on("disconnect", update);
        update();
        return () => { socket.off("connect", update); socket.off("disconnect", update); };
    }, []);

    // -----------------------------------------------------
    //      useChatsocket
    // -----------------------------------------------------
    const handleReceiveMessage = useCallback(
        (newMessage) => {

            inboxRevision.current++;

            const senderId = String(newMessage.senderId);

            const isOutsideActiveChat = senderId !== String(activePeer.current);
            const soundEnabled = localStorage.getItem("chatnova_notification_sound") !== "false";
            const selectedSound = localStorage.getItem("chatnova_notification_sound_type") || "default";
            if (soundEnabled && (isOutsideActiveChat || document.hidden)) {
                playNotificationSound(selectedSound);
            }

            setLastMessages((prev) => ({
                ...prev,
                [senderId]: newMessage
            }));

            if (senderId === String(activePeer.current)) {

                setMessages((prevMessages) => [
                    ...prevMessages,
                    newMessage
                ]);

                return;
            }

            setUnreadCounts((prev) => ({
                ...prev,
                [senderId]: (prev[senderId] || 0) + 1
            }));

        },
        [selectedUser]
    );

    const handleMessageSent = useCallback(
        (savedMessage) => {

            inboxRevision.current++;

            // Agar isi user ke saath current chat open hai
            if (
                String(savedMessage.receiverId) ===
                String(activePeer.current)
            ) {

                setMessages((prevMessages) => {
                    const alreadyExists = prevMessages.some(
                        (msg) =>
                            String(msg._id) ===
                            String(savedMessage._id)
                    );

                    if (alreadyExists) {
                        return prevMessages;
                    }

                    return [
                        ...prevMessages,
                        savedMessage
                    ];

                });

            }

            // Last message update
            setLastMessages((prev) => ({
                ...prev,
                [String(savedMessage.receiverId)]: savedMessage
            }));

        },
        [selectedUser]
    );

    const handleTyping = useCallback(({ senderId }) => {
        setTypingUsers((prev) => ({
            ...prev,
            [String(senderId)]: true
        }));
    }, []);

    const handleStopTyping = useCallback(({ senderId }) => {
        setTypingUsers((prev) => ({
            ...prev,
            [String(senderId)]: false
        }));
    }, []);

    const handleMessagesRead = useCallback(({ readerId }) => {
        if (selectedUser && String(readerId) === String(selectedUser)) {
            setMessages((prevMessages) =>
                prevMessages.map((msg) => ({
                    ...msg,
                    isRead: true
                }))
            );
        }
    }, [selectedUser]);

    const handleMessageDelivered = useCallback(({ messageId, receiverId }) => {
        if (selectedUser && String(receiverId) === String(selectedUser)) {
            setMessages((prev) => prev.map((msg) =>
                String(msg._id) === String(messageId)
                    ? { ...msg, isDelivered: true }
                    : msg
            ));
        }
    }, [selectedUser]);

    const handleMessagesDelivered = useCallback(({ messageIds = [], receiverId }) => {
        if (selectedUser && String(receiverId) === String(selectedUser)) {
            const deliveredIds = new Set(messageIds.map(String));
            setMessages((prev) => prev.map((msg) =>
                deliveredIds.has(String(msg._id))
                    ? { ...msg, isDelivered: true }
                    : msg
            ));
        }
    }, [selectedUser]);

    const handleMessageReactionUpdated = useCallback(({ messageId, reactions }) => {
        setMessages((prevMessages) => prevMessages.map((msg) =>
            String(msg._id) === String(messageId)
                ? { ...msg, reactions }
                : msg
        ));
    }, []);

    const handlePresenceUpdated = useCallback((presence) => {
        if (!presence?.userId) return;
        setPresenceByUser((prev) => ({
            ...prev,
            [String(presence.userId)]: {
                ...(prev[String(presence.userId)] || {}),
                ...presence
            }
        }));
    }, []);

    const {
        onlineUsers,
        sendMessage: sendSocketMessage,
        emitTyping,
        emitStopTyping,
        markMessagesRead,
        emitMessageReaction,
        callUser: sendCallUser,
        acceptCall: sendCallAccepted,
        sendIceCandidate,
        sendIceRestartOffer,
        sendIceRestartAnswer,
        endCall: sendSocketEndCall,
        setActiveChat,
        setCallHandlers
    } = useChatSocket(
        user?.id,
        {
            onReceiveMessage: handleReceiveMessage,
            onMessageSent: handleMessageSent,

            onTyping: handleTyping,
            onStopTyping: handleStopTyping,
            onMessagesRead: handleMessagesRead,
            onMessageDelivered: handleMessageDelivered,
            onMessagesDelivered: handleMessagesDelivered,
            onMessageReactionUpdated: handleMessageReactionUpdated,
            onPresenceUpdated: handlePresenceUpdated

        }
    );

    // --------------------------------------------------------------------
    //          useWebRTC
    // --------------------------------------------------------------------

    const handleRemoteStream = useCallback((remoteStream) => {

        remoteStreamRef.current = remoteStream;

        if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remoteStream;

            console.log(
                "✅ Remote audio attached to audio element"
            );
        }

        if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = remoteStream;

            console.log(
                "✅ Remote video attached to video element"
            );
        }

        console.log(
            "✅ Remote stream received in Chat.jsx"
        );

    }, []);

    const handleMediaCleanup = useCallback(() => {
        if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = null;
        }

        if (localVideoRef.current) {
            localVideoRef.current.srcObject = null;
        }

        if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = null;
        }

        console.log("🧹 Media elements cleaned");
    }, []);

    const {
        peerConnectionRef,
        localStreamRef,
        remoteStreamRef,
        remoteOfferRef,
        pendingIceCandidatesRef,

        callType,
        setCallType,

        callStatus,
        setCallStatus,

        caller,
        setCaller,

        isMuted,
        setIsMuted,

        isCameraOff,
        setIsCameraOff,

        createPeerConnection,
        getMicrophoneStream,
        getVideoStream,
        createOffer,
        createAnswer,

        handleCallAnswered,
        handleRemoteIceCandidate,
        handleIceRestartOffer,
        handleIceRestartAnswer,
        cleanupCall,
        handleCallEnded
    } = useWebRTC({
        sendIceCandidate,
        sendIceRestartOffer,
        sendIceRestartAnswer,
        onRemoteStream: handleRemoteStream,
        onCallCleanup: handleMediaCleanup
    });

    const handleConnectionRemoved = useCallback((payload) => {
        forgetPeer(payload?.userId);
        if (activePeer.current && String(payload?.userId) === String(activePeer.current)) {
            if (callStatus !== "idle") endCall(payload.userId);
            activePeer.current = null;
            setActiveChat(null);
            setSelectedUser(null);
            setMessages([]);
            setShowChat(false);
        }
    }, [selectedUser, callStatus]);
    const { connections, incoming, outgoing, refresh: refreshConnections, pendingCount, loading: connectionsLoading, error: connectionsError, request: sendConnectionRequest, accept: acceptConnection, reject: rejectConnection, remove: removeConnection } = useConnections({
        onRequestReceived: handleConnectionRequestNotification,
        onConnectionRemoved: handleConnectionRemoved
    });
    const { users: discoverUsers, loading: discoverLoading, hasMore: discoverHasMore, error: discoverError, loadMore: loadMoreDiscover, refresh: refreshDiscover, updateRelation } = useDiscoverUsers(discoverQuery);
    useEffect(() => {
        if (activeTab === "discover") refreshDiscover();
    }, [connections, incoming, outgoing]);

    // --------------------------------------------------------------------
    // 
    // --------------------------------------------------------------------

    useEffect(() => {
        setCallHandlers({
            onIncomingCall: (callData) => {
                remoteOfferRef.current = callData.offer;

                setCaller(callData.callerId);
                setCallType(callData.callType);
                setCallStatus("incoming");
            },

            onCallAnswered: handleCallAnswered,
            onIceCandidate: handleRemoteIceCandidate,
            onCallEnded: handleCallEnded,

            onIceRestartOffer: handleIceRestartOffer,
            onIceRestartAnswer: handleIceRestartAnswer,
        });
    }, [
        setCallHandlers,
        handleCallAnswered,
        handleRemoteIceCandidate,
        handleCallEnded,

        handleIceRestartOffer,
        handleIceRestartAnswer
    ]);

    // --------------------------------------------------------------------
    // 
    // --------------------------------------------------------------------

    const selectedUserBase = connections.find(
        (connection) => String(connection.userId) === String(selectedUser)
    ) || onlineUsers.find((onlineUser) => String(onlineUser.userId) === String(selectedUser));
    const selectedUserData = {
        ...(selectedUserBase || {}),
        ...(presenceByUser[String(selectedUser)] || {})
    };

    const selectedUsername = selectedUserData?.username || selectedUser;
    const selectedUserPicture = selectedUserData?.profilePicture || "";
    const selectedUserIsOnline = selectedUserData?.status === "online" || onlineUsers.some(
        (onlineUser) => String(onlineUser.userId) === String(selectedUser)
    );

    const callerUserData = connections.find((connection) => String(connection.userId) === String(caller)) || onlineUsers.find((onlineUser) => String(onlineUser.userId) === String(caller));

    const callerUsername = callerUserData?.username || caller;
    const callerUserPicture = callerUserData?.profilePicture || "";


    const sendMessage = () => {

        if (!socket.connected || !message.trim() || !selectedUser) {
            return;
        }

        const messageText = message.trim();

        if (emitStopTyping) {
            emitStopTyping(selectedUser);
        }


        sendSocketMessage(
            selectedUser,
            messageText
        );

        setMessage("");
    };

    useEffect(() => {
        if (!selectedUser) return;
        const controller = new AbortController();
        async function hydrate() {
            try {
                const res = await authFetch(`${import.meta.env.VITE_API_URL}/api/messages/${selectedUser}`, { signal: controller.signal });
                const data = await res.json();
                if (controller.signal.aborted || activePeer.current !== selectedUser) return;
                if (!res.ok || !data.success) {
                    if (res.status === 403) {
                        forgetPeer(selectedUser);
                        setMessages([]);
                        activePeer.current = null;
                        setActiveChat(null);
                        setSelectedUser(null);
                        setShowChat(false);
                        setActionError("This conversation is no longer available.");
                        return;
                    }
                    throw new Error("History unavailable");
                }
                setMessages(live => {
                    const byId = new Map(data.messages.map(item => [String(item._id), item]));
                    for (const item of live) byId.set(String(item._id), item);
                    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || String(a._id).localeCompare(String(b._id)));
                });
                setHistoryState("ready");
            } catch {
                if (!controller.signal.aborted && activePeer.current === selectedUser) setHistoryState("error");
            }
        }
        hydrate();
        return () => controller.abort();
    }, [selectedUser, historyRetry]);

    useEffect(() => {
        let stopped = false;
        let controller;
        let timer;
        async function hydrate() {
            controller?.abort();
            clearTimeout(timer);
            const request = new AbortController();
            controller = request;
            const revision = inboxRevision.current;
            try {
                const res = await authFetch(`${import.meta.env.VITE_API_URL}/api/messages/unread`, { signal: request.signal });
                const data = await res.json();
                if (stopped || request.signal.aborted) return;
                if (!res.ok || !data.success) throw new Error("Inbox unavailable");
                if (revision !== inboxRevision.current) {
                    timer = setTimeout(hydrate, 250);
                    return;
                }
                const counts = data.unreadCounts || {};
                if (activePeer.current) delete counts[activePeer.current];
                setUnreadCounts(counts);
                setLastMessages(data.lastMessages || {});
                setSummaryError("");
            } catch {
                if (!stopped && !request.signal.aborted) setSummaryError("Could not refresh the inbox.");
            }
        }
        function reconnect() {
            hydrate();
            if (activePeer.current) setHistoryRetry(value => value + 1);
        }
        hydrate();
        socket.on("connect", reconnect);
        return () => { stopped = true; clearTimeout(timer); controller?.abort(); socket.off("connect", reconnect); };
    }, [summaryRetry]);

    useEffect(() => {
        const lifetime = 86400000;
        const expiries = [...messages, ...Object.values(lastMessages)].map(item => Date.parse(item.createdAt) + lifetime);
        if (!expiries.length) return;
        const expire = () => {
            const cutoff = Date.now() - lifetime;
            const expiredPeers = Object.keys(lastMessages).filter(id => Date.parse(lastMessages[id].createdAt) <= cutoff);
            setMessages(current => current.filter(item => Date.parse(item.createdAt) > cutoff));
            if (expiredPeers.length) {
                setLastMessages(current => Object.fromEntries(Object.entries(current).filter(([, item]) => Date.parse(item.createdAt) > cutoff)));
                setSummaryRetry(value => value + 1);
            }
        };
        const first = expiries.reduce((min, value) => Math.min(min, value), Infinity);
        const timer = setTimeout(expire, Math.max(0, first - Date.now()) + 5);
        function onVisible() { if (!document.hidden && Date.now() >= first) expire(); }
        document.addEventListener("visibilitychange", onVisible);
        return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
    }, [messages, lastMessages]);

    const startAudioCall = async () => {

        if (!selectedUser) {
            return;
        }

        const peerConnection =
            createPeerConnection(selectedUser, true);

        const stream =
            await getMicrophoneStream();

        if (!stream) {

            peerConnection.close();

            peerConnectionRef.current = null;

            return;
        }

        stream.getTracks().forEach((track) => {

            peerConnection.addTrack(
                track,
                stream
            );

        });

        console.log(
            "Microphone track added to WebRTC"
        );

        const offer =
            await createOffer(
                peerConnection
            );

        if (!offer) {

            stream.getTracks().forEach(
                (track) => track.stop()
            );

            peerConnection.close();

            peerConnectionRef.current = null;
            localStreamRef.current = null;

            return;
        }

        setCallType("audio");
        setCallStatus("calling");

        sendCallUser({
            receiverId: selectedUser,
            callerId: user.id,
            callType: "audio",
            offer
        });

        console.log(
            "Starting audio call with:",
            selectedUser
        );
    };

    const startVideoCall = async () => {

        if (!selectedUser) {
            return;
        }

        const peerConnection =
            createPeerConnection(selectedUser, true);

        const stream =
            await getVideoStream();

        if (!stream) {

            peerConnection.close();

            peerConnectionRef.current = null;

            return;
        }

        stream.getTracks().forEach((track) => {

            peerConnection.addTrack(
                track,
                stream
            );

        });

        console.log(
            "Audio + video tracks added to WebRTC"
        );

        const offer = await createOffer(peerConnection);

        if (!offer) {
            stream.getTracks().forEach((track) => track.stop());
            peerConnection.close();
            peerConnectionRef.current = null;
            localStreamRef.current = null;
            return;
        }

        console.log(
            "Video call offer created:",
            offer
        );

        setCallType("video");
        setCallStatus("calling");

        sendCallUser({
            receiverId: selectedUser,
            callerId: user.id,
            callType: "video",
            offer
        });

        console.log(
            "Video call offer sent to:",
            selectedUser
        );
    };

    useEffect(() => {

        const localStream = localStreamRef.current;

        if (localStream && localVideoRef.current) {
            localVideoRef.current.srcObject = localStream;
            console.log("✅ Local video attached to video element");
        }

        const remoteStream = remoteStreamRef.current;

        if (remoteStream && remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = remoteStream;

            console.log("✅ Remote video attached to video element");
        }

    }, [callStatus, callType]);

    const toggleCamera = () => {

        const stream = localStreamRef.current;

        if (!stream) {
            return;
        }

        const videoTrack =
            stream.getVideoTracks()[0];

        if (!videoTrack) {
            return;
        }

        videoTrack.enabled =
            !videoTrack.enabled;

        setIsCameraOff(!videoTrack.enabled);

    };

    const acceptAudioCall = async () => {

        if (!caller || !remoteOfferRef.current) {
            console.error(
                "Missing caller or offer"
            );
            return;
        }

        const peerConnection =
            createPeerConnection(caller);

        const stream =
            await getMicrophoneStream();

        if (!stream) {

            peerConnection.close();

            peerConnectionRef.current = null;

            return;
        }

        stream.getTracks().forEach((track) => {

            peerConnection.addTrack(
                track,
                stream
            );

        });

        console.log(
            "Receiver microphone track added"
        );

        const answer =
            await createAnswer(
                peerConnection,
                remoteOfferRef.current
            );

        if (!answer) {
            return;
        }

        sendCallAccepted({
            callerId: caller,
            answer
        });

        setCallStatus("connected");

        console.log(
            "Audio call accepted"
        );
    };

    const acceptVideoCall = async () => {

        if (!caller || !remoteOfferRef.current) {

            console.error(
                "Missing caller or offer"
            );

            return;
        }

        const peerConnection =
            createPeerConnection(caller);

        const stream =
            await getVideoStream();

        if (!stream) {

            peerConnection.close();

            peerConnectionRef.current = null;

            return;
        }

        stream.getTracks().forEach((track) => {

            peerConnection.addTrack(
                track,
                stream
            );

        });

        console.log(
            "Receiver audio + video tracks added"
        );

        const answer = await createAnswer(
            peerConnection,
            remoteOfferRef.current
        );

        if (!answer) {
            return;
        }

        sendCallAccepted({
            callerId: caller,
            answer
        });

        setCallStatus("connected");

        console.log("Video call accepted");

    };

    const toggleMute = () => {

        const stream = localStreamRef.current;

        if (!stream) {
            return;
        }

        const audioTrack =
            stream.getAudioTracks()[0];

        if (!audioTrack) {
            return;
        }

        audioTrack.enabled =
            !audioTrack.enabled;

        setIsMuted(!audioTrack.enabled);

        console.log(
            audioTrack.enabled
                ? "Microphone unmuted"
                : "Microphone muted"
        );
    };

    const endCall = (targetUserId) => {
        console.log("Ending call:", targetUserId);

        const targetId =
            targetUserId !== null && targetUserId !== undefined
                ? String(targetUserId)
                : null;

        cleanupCall();

        if (targetId) {
            console.log("📴 Sending endCall to:", targetId);
            sendSocketEndCall(targetId);
        }
    };

    const onlineIds = new Set(onlineUsers.map((item) => String(item.userId)));

    // Merge API data with the latest socket presence event. The API's privacy-filtered
    // values remain the fallback, while an explicit null lastSeen from the socket is respected.
    const enrichWithPresence = (item) => {
        const live = presenceByUser[String(item.userId)] || {};
        const status = live.status || (onlineIds.has(String(item.userId)) ? "online" : item.status || "offline");

        return {
            ...item,
            ...live,
            status,
            bio: live.bio ?? item.bio ?? "",
            lastSeen: Object.prototype.hasOwnProperty.call(live, "lastSeen")
                ? live.lastSeen
                : (item.lastSeen ?? null)
        };
    };

    // Online contacts appear first; among offline contacts, most recently seen appear first.
    const sortByPresence = (a, b) => {
        const onlineDifference = Number(b.status === "online") - Number(a.status === "online");
        if (onlineDifference !== 0) return onlineDifference;

        const aTime = a.lastSeen ? new Date(a.lastSeen).getTime() : 0;
        const bTime = b.lastSeen ? new Date(b.lastSeen).getTime() : 0;
        if (aTime !== bTime) return bTime - aTime;

        return String(a.username || "").localeCompare(String(b.username || ""));
    };

    const enrichedConnections = connections.map(enrichWithPresence).sort(sortByPresence);
    const onlineConnections = enrichedConnections.filter((item) => item.status === "online");
    const enrichedDiscoverUsers = discoverUsers.map(enrichWithPresence).sort(sortByPresence);
    const enrichedIncoming = incoming.map(enrichWithPresence).sort(sortByPresence);
    const enrichedOutgoing = outgoing.map(enrichWithPresence).sort(sortByPresence);

    const sidebarUsers = activeTab === "online" ? onlineConnections
        : activeTab === "meet" ? enrichedConnections.filter(person => person.username.toLowerCase().includes(inboxQuery.trim().toLowerCase()))
            .sort((a, b) => (Date.parse(lastMessages[b.userId]?.createdAt) || 0) - (Date.parse(lastMessages[a.userId]?.createdAt) || 0) ||
                a.username.localeCompare(b.username))
            : activeTab === "discover" ? enrichedDiscoverUsers
                : { incoming: enrichedIncoming, outgoing: enrichedOutgoing };

    const handleConnectionAction = async (action, item) => {
        setActionError("");
        const userId = String(item.userId);
        const connectionId = item.connectionId || incoming.find((entry) => String(entry.userId) === userId)?.connectionId;
        const previousRelation = item.relation;
        try {
            if (action === "request") {
                updateRelation(userId, "request_sent");
                try { await sendConnectionRequest(userId); }
                catch (error) { updateRelation(userId, previousRelation || "none"); throw error; }
                refreshDiscover();
            } else if (action === "accept") {
                await acceptConnection(connectionId);
                refreshDiscover();
            } else if (action === "reject") {
                await rejectConnection(connectionId);
                refreshDiscover();
            } else if (action === "remove") {
                await removeConnection(connectionId);
                forgetPeer(userId);
                if (activePeer.current && String(activePeer.current) === userId) {
                    if (callStatus !== "idle") endCall(selectedUser);
                    activePeer.current = null;
                    setActiveChat(null);
                    setSelectedUser(null);
                    setMessages([]);
                    setShowChat(false);
                }
                refreshDiscover();
            }
        } catch (error) {
            setActionError(error.message || "Something went wrong");
        }
    };

    const selectUser = async (userId) => {

        if (activePeer.current === userId) return;
        if (activePeer.current) emitStopTyping?.(activePeer.current);
        activePeer.current = userId;
        inboxRevision.current++;
        setHistoryState("loading");
        setSelectedUser(userId);
        setActiveChat(userId);
        setMessages([]);
        setShowChat(true);
        setUnreadCounts(prev => ({ ...prev, [userId]: 0 }));
        markMessagesRead?.(userId);
        try {
            const res = await authFetch(`${import.meta.env.VITE_API_URL}/api/messages/read/${userId}`, { method: "PUT" });
            if (!res.ok) throw new Error("Read update failed");
        } catch { setSummaryRetry(value => value + 1); }
    };

    const handleBackToSidebar = () => {
        const previous = activePeer.current;
        activePeer.current = null;
        setMessages([]);
        requestAnimationFrame(() => document.querySelector(`.inbox-row[data-peer="${previous}"]`)?.focus());
        if (selectedUser && emitStopTyping) {
            emitStopTyping(selectedUser);
        }
        setActiveChat(null);
        setSelectedUser(null);
        setShowChat(false);
    };

    return (
        <div className={`chat-page ${showChat ? "mobile-chat-open" : "mobile-sidebar-open"}`}>

            
            <ProfileMenu
                user={user}
            />

            <Sidebar
                activeTab={activeTab}
                setActiveTab={(tab) => { setActiveTab(tab); setActionError(""); }}
                users={sidebarUsers}
                selectedUser={selectedUser}
                onSelectUser={selectUser}
                searchText={discoverQuery}
                setSearchText={setDiscoverQuery}
                lastMessages={lastMessages}
                unreadCounts={unreadCounts}
                typingUsers={typingUsers}
                onAction={handleConnectionAction}
                onScrollEnd={() => { if (activeTab === "discover" && discoverHasMore) loadMoreDiscover(); }}
                loading={activeTab === "discover" ? discoverLoading : connectionsLoading}
                error={actionError || (activeTab === "discover" ? discoverError : connectionsError) || (activeTab === "meet" ? summaryError : "")}
                drafts={drafts} inboxQuery={inboxQuery} setInboxQuery={setInboxQuery}
                onRetry={() => { refreshConnections(); setSummaryRetry(value => value + 1); }}
                pendingCount={pendingCount}
            />

            <ChatWindow
                selectedUser={selectedUser}
                headerUsername={selectedUsername}
                profilePicture={selectedUserPicture}
                connected={connected} historyState={historyState} retryHistory={() => { setHistoryState("loading"); setHistoryRetry(n => n + 1); }}
                onRemove={() => {
                    const peer = connections.find(item => String(item.userId) === String(selectedUser));
                    if (peer && window.confirm("Remove your connection with " + peer.username + "?")) handleConnectionAction("remove", peer);
                }}
                messages={messages}
                message={message}
                setMessage={setMessage}
                onSend={sendMessage}
                currentUserId={user.id}
                isOnline={selectedUserIsOnline}
                lastSeen={selectedUserData?.lastSeen || null}
                bio={selectedUserData?.bio || ""}
                onBack={handleBackToSidebar}
                onAudioCall={startAudioCall}
                onVideoCall={startVideoCall}
                isTyping={typingUsers[String(selectedUser)] === true}
                onTyping={emitTyping}
                onStopTyping={emitStopTyping}
                onReact={emitMessageReaction}
            />

            {callStatus === "calling" && (
                <CallingOverlay
                    selectedUser={selectedUser}
                    displayName={selectedUsername}
                    profilePicture={selectedUserPicture}
                    callType={callType}
                    onEndCall={() => endCall(selectedUser)}
                />
            )}

            {callStatus === "incoming" && (
                <IncomingCallOverlay
                    caller={caller}
                    displayName={callerUsername}
                    profilePicture={callerUserPicture}
                    callType={callType}
                    onAccept={
                        callType === "video"
                            ? acceptVideoCall
                            : acceptAudioCall
                    }
                    onReject={() => endCall(caller)}
                />
            )}

            {callStatus === "connected" &&
                callType === "audio" && (
                    <ConnectedCallOverlay
                        caller={caller}
                        selectedUser={selectedUser}
                        displayName={selectedUsername}
                        profilePicture={selectedUserPicture}
                        callType={callType}
                        isMuted={isMuted}
                        onMute={toggleMute}
                        onEndCall={() => endCall(selectedUser || caller)}
                    />
                )}
            {callStatus === "connected" &&
                callType === "video" &&
                (
                    <VideoCall
                        localVideoRef={localVideoRef}
                        remoteVideoRef={remoteVideoRef}
                        remoteUserName={selectedUsername}
                        isMuted={isMuted}
                        isCameraOff={isCameraOff}
                        onMute={toggleMute}
                        onCamera={toggleCamera}
                        onEndCall={() => endCall(selectedUser || caller)}
                    />
                )
            }
            <audio
                ref={remoteAudioRef}
                autoPlay
            />
        </div >
    );
}

export default Chat;
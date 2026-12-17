import { useNavigate, useSearchParams } from "react-router-dom";
import ProfileModal from "../components/profilemenu/ProfileModal";
import SettingsModal from "../components/profilemenu/SettingsModal";
import SignOutDialog from "../components/profilemenu/SignOutDialog";
import { followRequest } from "../components/follows/api";
import useSendOutbox from "../hooks/useSendOutbox";
import { authFetch } from "../auth/webSession";
import socket from "../socket";
import { mergeMessages, useThreadHistory } from "../hooks/useThreadHistory";
import { fetchCallIce } from "../hooks/callIce";
import useCallChannel from "../hooks/useCallChannel";
import useChatSocket from "../hooks/useChatSocket";
import useWebRTC from "../hooks/useWebRTC";
import useConnections from "../hooks/useConnections";
import useDiscoverUsers from "../hooks/useDiscoverUsers";

import ProfileMenu from "../components/profilemenu/ProfileMenu";
import Sidebar from "../components/sidebar/Sidebar";
import ChatWindow from "../components/chat/ChatWindow";
import CallDeviceCheck from "../components/calls/CallDeviceCheck";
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


import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

const GroupManager = lazy(() => import("../components/groups/GroupManager"));

const FollowingFeed = lazy(() => import("../components/social/FollowingFeed"));
const FollowCenter = lazy(() => import("../components/follows/FollowCenter"));
const ActivityInbox = lazy(() => import("../components/activity/ActivityInbox"));

function Chat() {
    const [selectedUser, setSelectedUser] = useState(null);
    const [viewParams, setViewParams] = useSearchParams();
    const view = viewParams.get("view") === "feed" ? "feed" : "inbox";
    const setView = name => setViewParams(name === "feed" ? { view: "feed" } : {}, { replace: true });
    const [panel, setPanel] = useState(null);
    const trigger = useRef(null);
    const navigate = useNavigate();
    function closePanel() {
        setPanel(null);
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
    function open(name, button) {
        if (name === "review") { navigate("/review"); return; }
        if (name === "inbox" || name === "feed") {
            if (activePeer.current) handleBackToSidebar();
            setView(name);
            setPanel(null);
            if (name === "inbox") setActiveTab("meet");
        } else {
            trigger.current = button;
            setPanel(name);
        }
    }
    function findPeople() {
        setView("inbox");
        setActiveTab("discover");
        requestAnimationFrame(() => document.querySelector('input[aria-label="Search people"]')?.focus());
    }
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
        outbox.forgetPeer(String(id));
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
    const [setup, setSetup] = useState(null);
    const setupRef = useRef(null);
    const dismissSetup = useCallback(() => {
        setupRef.current?.controller.abort();
        setupRef.current = null;
        setSetup(null);
    }, []);
    const remoteAudioRef = useRef(null);
    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);

    // ---------------------------------------------------------
    const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("user")));
    useEffect(() => {
        const onTone = ({ kind, actor, tone }) => {
            if (kind === "message" && actor === String(activePeer.current) && !document.hidden) return;
            playNotificationSound(tone);
        };
        socket.on("notificationTone", onTone);
        return () => socket.off("notificationTone", onTone);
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

            setLastMessages((prev) => ({
                ...prev,
                [senderId]: newMessage
            }));

            if (senderId === String(activePeer.current)) {

                setMessages(previous => mergeMessages(previous, [newMessage]));

                return;
            }

            setUnreadCounts((prev) => ({
                ...prev,
                [senderId]: (prev[senderId] || 0) + 1
            }));

        },
        [selectedUser]
    );

    const handleMessageSent = useCallback(saved => {
        inboxRevision.current++;
        const peer = String(saved.receiverId);
        if (peer === String(activePeer.current)) setMessages(previous => mergeMessages(previous, [saved]));
        setLastMessages(previous => {
            const last = previous[peer];
            if (last && (last.createdAt > saved.createdAt || (last.createdAt === saved.createdAt && last._id > saved._id))) return previous;
            return { ...previous, [peer]: saved };
        });
    }, []);
    const outbox = useSendOutbox(user?.id, handleMessageSent, messages);
    const [sendError, setSendError] = useState("");
    useEffect(() => setSendError(""), [selectedUser, message]);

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
        emitTyping,
        emitStopTyping,
        markMessagesRead,
        emitMessageReaction,
        setActiveChat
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

    const {prepare, confirm, cancelAttempt, sendIceCandidate, sendIceRestartOffer, sendIceRestartAnswer,
        endCall: sendSocketEndCall, setCallHandlers} = useCallChannel(user?.id);
        
    const [callNotice, setCallNotice] = useState("");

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
        sendSocketEndCall();
        dismissSetup();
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
    }, [dismissSetup, sendSocketEndCall]);

    const {
        callPeer, peerConnectionRef,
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
        if (setupRef.current?.peer === payload?.userId) dismissSetup();
        if ([caller, callPeer.current].some(id => id && String(id) === String(payload?.userId))) cleanupCall();
        if (activePeer.current && String(payload?.userId) === String(activePeer.current)) {
            activePeer.current = null;
            setActiveChat(null);
            setSelectedUser(null);
            setMessages([]);
            setShowChat(false);
        }
    }, [caller, callPeer, cleanupCall]);
    const { connections, incoming, outgoing, refresh: refreshConnections, pendingCount, loading: connectionsLoading, error: connectionsError, request: sendConnectionRequest, accept: acceptConnection, reject: rejectConnection, remove: removeConnection } = useConnections({
        onConnectionRemoved: handleConnectionRemoved
    });
    const { users: discoverUsers, loading: discoverLoading, hasMore: discoverHasMore, error: discoverError, loadMore: loadMoreDiscover, refresh: refreshDiscover, updateRelation } = useDiscoverUsers(discoverQuery, activeTab === "discover");
    useEffect(() => {
        if (activeTab === "discover") refreshDiscover();
    }, [activeTab, connections, incoming, outgoing, refreshDiscover]);
    useEffect(() => {
        if (activeTab !== "discover") return;
        const refresh = () => { if (!document.hidden) refreshDiscover(); };
        socket.on("followsChanged", refresh);
        socket.on("connect", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            socket.off("followsChanged", refresh); socket.off("connect", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [activeTab, refreshDiscover]);

    // --------------------------------------------------------------------
    // 
    // --------------------------------------------------------------------

    useEffect(() => {
        setCallHandlers({
            onIncomingCall: (callData) => {
                if (peerConnectionRef.current || remoteOfferRef.current) return;
                dismissSetup();
                setCallNotice("");
                remoteOfferRef.current = callData.offer;

                setCaller(callData.callerId);
                setCallType(callData.callType);
                setCallStatus("incoming");
            },

            onCallAnswered: handleCallAnswered,
            onIceCandidate: handleRemoteIceCandidate,
            onCallEnded: ({reason}) => {
                handleCallEnded();
                const notices = { answered_elsewhere:"Call answered on another device.", unanswered:"No answer.",
                    disconnected:"The call disconnected." };
                setCallNotice(notices[reason] || "");
            },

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

    useEffect(() => {
        if (setup && !setup.incoming && (setup.peer !== selectedUser || !selectedUserIsOnline)) dismissSetup();
    }, [setup, selectedUser, selectedUserIsOnline, dismissSetup]);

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


        const error = outbox.enqueue(String(selectedUser), messageText);
        if (error) { setSendError(error); return; }
        setMessage("");
    };

    const pagination = useThreadHistory({
        peer: selectedUser, activePeer, retry: historyRetry, setMessages, setHistoryState,
        onForbidden: peer => {
            forgetPeer(peer);
            setMessages([]);
            activePeer.current = null;
            setActiveChat(null);
            setSelectedUser(null);
            setShowChat(false);
            setActionError("This conversation is no longer available.");
        }
    });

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

    useEffect(() => {
        socket.on("disconnect", cleanupCall);
        window.addEventListener("pagehide", cleanupCall);
        return () => {
            socket.off("disconnect", cleanupCall);
            window.removeEventListener("pagehide", cleanupCall);
            cleanupCall();
        };
    }, [cleanupCall]);

    useEffect(() => {
        if (callStatus !== "connected") return;
        const pc = peerConnectionRef.current;
        const timer = setTimeout(() => {
            if (pc && peerConnectionRef.current === pc &&
                !["connected", "completed"].includes(pc.iceConnectionState)) {
                cleanupCall();
                setCallNotice("Could not establish a media connection. Check your network or call relay and try again.");
            }
        }, 30000);
        return () => clearTimeout(timer);
    }, [callStatus, cleanupCall, peerConnectionRef]);

    function openDeviceCheck(type, incoming = false) {
        const peer = incoming ? caller : selectedUser;
        if (!socket.connected || !peer || setupRef.current || peerConnectionRef.current) return;
        if (incoming ? callStatus !== "incoming" : callStatus !== "idle") return;
        setCallNotice("");
        const next = { type, incoming, peer, name: incoming ? callerUsername : selectedUsername,
            controller: new AbortController() };
        setupRef.current = next;
        setSetup(next);
    }

    async function joinPreparedCall(check, stream, takeStream) {
        const current = () => setupRef.current === check && socket.connected &&
            (check.incoming ? Boolean(remoteOfferRef.current) : activePeer.current === check.peer);
        if (!current()) throw new Error("Call unavailable. Close this check and reopen the chat.");
        const ice = await fetchCallIce(check.peer);
        if (!current()) throw new Error("This call has ended.");
        const pc = createPeerConnection(check.peer, !check.incoming, ice);
        const attempt = prepare(check.peer, check.incoming);
        let transferred = false;
        const discard = () => {
            pc.close();
            if (peerConnectionRef.current === pc) {
                peerConnectionRef.current = null;
                callPeer.current = null;
            }
        };
        const signal = check.controller.signal;
        signal.addEventListener("abort", discard, { once: true });
        try {
            for (const track of stream.getTracks()) pc.addTrack(track, stream);
            const description = check.incoming ? await createAnswer(pc, remoteOfferRef.current) : await createOffer(pc);
            if (!description || !current()) throw new Error("Could not connect. Check your network and try again.");
            await confirm(attempt, check.type, description, check.incoming);
            if (!current()) throw new Error("This call has ended.");
            takeStream();
            localStreamRef.current = stream;
            transferred = true;
            signal.removeEventListener("abort", discard);
            setCallType(check.type);
            setCallStatus(check.incoming ? "connected" : "calling");
            dismissSetup();
        } finally {
            signal.removeEventListener("abort", discard);
            if (!transferred) {
                discard();
                cancelAttempt(attempt);
                if (check.incoming && current()) {
                    cleanupCall();
                    setCallNotice("Could not join this call.");
                }
            }
        }
    }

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

    const endCall = cleanupCall;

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
            if (action === "follow") {
                try { await followRequest("/to/" + userId, "PUT"); }
                finally { await refreshDiscover(); }
            } else if (action === "request") {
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
                    if ([caller, callPeer.current].includes(userId)) endCall();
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

            
            <ProfileMenu user={user} onOpen={open} active={panel || view} connected={connected}
                unread={Object.values(unreadCounts).reduce((total, count) => total + count, 0)} />
            <Suspense fallback={<p className="call-result" role="status">Opening…</p>}>
                {panel === "groups" && <GroupManager contacts={enrichedConnections} onClose={closePanel}/>}
                {panel === "follows" && <FollowCenter onClose={closePanel}/>}
                {panel === "activity" && <ActivityInbox onClose={closePanel}/>}
            </Suspense>
            {panel === "profile" && <ProfileModal user={user} onProfileUpdated={setUser} onOpen={open} onClose={closePanel}/>}
            {panel === "settings" && <SettingsModal onClose={closePanel} onOpen={open} canReview={user.canReviewMessages}/>}
            {panel === "logout" && <SignOutDialog onClose={closePanel}/>}
            {view === "feed" ? <Suspense fallback={<p role="status">Loading feed…</p>}>
                <FollowingFeed onFind={findPeople}/>
            </Suspense> : <>
            <Sidebar onOpen={open} user={user} activeTab={activeTab}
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
                pendingSends={outbox.items} drafts={drafts} inboxQuery={inboxQuery} setInboxQuery={setInboxQuery}
                onRetry={() => { refreshConnections(); setSummaryRetry(value => value + 1); }}
                pendingCount={pendingCount}
            />

            <ChatWindow key={selectedUser || "empty"}
                emptyActions={{ contact: enrichedConnections[0], onChat: selectUser, onFind: findPeople, onOpen: open }}
                selectedUser={selectedUser}
                headerUsername={selectedUsername}
                profilePicture={selectedUserPicture}
                outbox={outbox} sendError={sendError} pagination={pagination} connected={connected} historyState={historyState} retryHistory={() => { setHistoryState("loading"); setHistoryRetry(n => n + 1); }}
                onRemove={() => {
                    const peer = connections.find(item => String(item.userId) === String(selectedUser));
                    if (peer && window.confirm("Remove your connection with " + peer.username + "?")) handleConnectionAction("remove", peer);
                }}
                messages={messages}
                message={message}
                setMessage={setMessage}
                onSend={sendMessage}
                onMediaSent={handleMessageSent}
                currentUserId={user.id}
                isOnline={selectedUserIsOnline}
                lastSeen={selectedUserData?.lastSeen || null}
                bio={selectedUserData?.bio || ""}
                onBack={handleBackToSidebar}
                onAudioCall={() => openDeviceCheck("audio")}
                onVideoCall={() => openDeviceCheck("video")}
                isTyping={typingUsers[String(selectedUser)] === true}
                onTyping={emitTyping}
                onStopTyping={emitStopTyping}
                onReact={emitMessageReaction}
            />

            </>}

            {callNotice && <div className="call-result" role="status">{callNotice}
                <button type="button" aria-label="Dismiss call notice" onClick={() => setCallNotice("")}>×</button></div>}
            {setup && <CallDeviceCheck setup={setup} onJoin={joinPreparedCall}
                onCancel={() => setup.incoming ? endCall(setup.peer) : dismissSetup()} />}
            {callStatus === "calling" && (
                <CallingOverlay
                    selectedUser={selectedUser}
                    displayName={selectedUsername}
                    profilePicture={selectedUserPicture}
                    callType={callType}
                    onEndCall={() => endCall(callPeer.current)}
                />
            )}

            {callStatus === "incoming" && !setup && (
                <IncomingCallOverlay
                    caller={caller}
                    displayName={callerUsername}
                    profilePicture={callerUserPicture}
                    callType={callType}
                    onAccept={() => openDeviceCheck(callType, true)}
                    onReject={() => endCall(caller)}
                />
            )}

            {callStatus === "connected" &&
                callType === "audio" && (
                    <ConnectedCallOverlay
                        caller={caller}
                        selectedUser={selectedUser}
                        displayName={caller ? callerUsername : selectedUsername}
                        profilePicture={caller ? callerUserPicture : selectedUserPicture}
                        callType={callType}
                        isMuted={isMuted}
                        onMute={toggleMute}
                        onEndCall={() => endCall(callPeer.current || caller)}
                    />
                )}
            {callStatus === "connected" &&
                callType === "video" &&
                (
                    <VideoCall
                        localVideoRef={localVideoRef}
                        remoteVideoRef={remoteVideoRef}
                        remoteUserName={caller ? callerUsername : selectedUsername}
                        isMuted={isMuted}
                        isCameraOff={isCameraOff}
                        onMute={toggleMute}
                        onCamera={toggleCamera}
                        onEndCall={() => endCall(callPeer.current || caller)}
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
import { flipCamera } from "../components/calls/flipCamera";
import { Mic, MicOff, PhoneOff, Maximize2 } from "lucide-react";
import { loadCamera, preloadCamera } from "../components/media/cameraPreload";
import { android } from "../android/bridge";
import { getPushState } from "../android/pushState";
import { hasMobileLayer, useMobileBack, usePhone } from "../hooks/useMobileBack";
import { useTabSwipe } from "../hooks/useTabSwipe";
import { normalize } from "../components/sidebar/inboxModel";
import { useVisualViewport } from "../hooks/useVisualViewport";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import SignOutDialog from "../components/profilemenu/SignOutDialog";
import { useGroupInbox } from "../components/groups/useGroupInbox";
import { useAttachmentQueue } from "../hooks/useAttachmentQueue";
import useSendOutbox from "../hooks/useSendOutbox";
import { authFetch } from "../auth/webSession";
import socket from "../socket";
import { useQuery } from "@tanstack/react-query";
import { myProfile } from "../cache/profile";
import { snapshotFetch } from "../cache/conditional";
import { usePrivateRead } from "../components/social/usePrivateRead";
import { forgetPeer as evictThread } from "../cache/client";
import { markRead, recordMessage } from "../cache/chat";
import { useThreadHistory, useInbox, useMessageExpiry } from "../hooks/useThreadHistory";
import { fetchCallIce } from "../hooks/callIce";
import useCallChannel, { finishIncoming } from "../hooks/useCallChannel";
import useNativeDecision from "../hooks/useNativeDecision";
import useChatSocket from "../hooks/useChatSocket";
import useWebRTC from "../hooks/useWebRTC";
import useConnections from "../hooks/useConnections";
import useDiscoverUsers from "../hooks/useDiscoverUsers";

import ProfileMenu from "../components/profilemenu/ProfileMenu";
import Sidebar from "../components/sidebar/Sidebar";
import { SharedSticker } from "../components/chat/StickerPreview";
import ChatWindow from "../components/chat/ChatWindow";
import CallDeviceCheck from "../components/calls/CallDeviceCheck";
import CallingOverlay from "../components/calls/CallingOverlay";
import IncomingCallOverlay from "../components/calls/IncomingCallOverlay";
import ConnectedCallOverlay from "../components/calls/ConnectedCallOverlay";
import { retryMicrophone } from "../components/calls/retryMicrophone";
import CallTone from "../components/calls/CallTone";
import useCallHealth from "../hooks/useCallHealth";
import { networkReady } from "../hooks/callHealth";
import CallAudio from "../components/calls/CallAudio";
import VideoCall from "../components/calls/VideoCall";

import { playNotificationSound } from "../utils/notificationSounds";


import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

const GroupPane = lazy(() => import("../components/groups/GroupPane"));
const GroupManager = lazy(() => import("../components/groups/GroupManager"));

const UserProfileView = lazy(() => import("../components/people/UserProfileView"));
const CameraDialog = lazy(loadCamera);
const loadFeed = () => import("../components/social/CommunityFeed");
const CommunityFeed = lazy(loadFeed);
const ActivityInbox = lazy(() => import("../components/activity/ActivityInbox"));
const SettingsView = lazy(() => import("../components/profilemenu/SettingsView"));

function Chat() {
    useVisualViewport();
    useEffect(() => preloadCamera(), []);
    const phone = usePhone();
    const [selectedUser, setSelectedUser] = useState(null);
    const [viewParams, setViewParams] = useSearchParams();
    const location = useLocation();
    const { data: user } = useQuery({ ...myProfile, staleTime: Infinity });
    const profileId = viewParams.has("user") ? viewParams.get("user").toLowerCase() || "invalid" : null;
    const ownProfileView = !profileId && viewParams.get("view") === "profile";
    const isOwnProfile = ownProfileView || profileId === "me" || (Boolean(profileId) && profileId === user?.id);
    const showingProfile = isOwnProfile || Boolean(profileId);
    const isActivityView = !showingProfile && viewParams.get("view") === "activity";
    const isSettingsView = !showingProfile && viewParams.get("view") === "settings";
    const isReportsView = !showingProfile && viewParams.get("view") === "reports";
    const isReviewView = !showingProfile && viewParams.get("view") === "review";
    const hasSubView = showingProfile || isActivityView || isSettingsView || isReportsView || isReviewView;
    const groupId = !hasSubView && viewParams.has("group") ? viewParams.get("group").toLowerCase() || "invalid" : null;
    const groupInbox = useGroupInbox();
    useEffect(() => {
        if (!user?.id || hasSubView || groupId || selectedUser || viewParams.get("view") === "feed" ||
            navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType || "")) return;
        let live = true;
        const timer = setTimeout(() => {
            if (document.hidden || !navigator.onLine) return;
            void loadFeed().catch(() => {});
            void import("../components/social/usePostPages").then(mod => live && mod.warmFeed()).catch(() => {});
        }, 1300);
        return () => { live = false; clearTimeout(timer); };
    }, [user?.id, hasSubView, groupId, selectedUser, viewParams]);
    const [manageId, setManageId] = useState(null);
    const view = !groupId && !hasSubView && viewParams.get("view") === "feed" ? "feed" : "inbox";
    const [activityUnreadRead] = usePrivateRead(["activity", "unread"], async signal => {
        const res = await snapshotFetch((import.meta.env.VITE_API_URL || "") + "/api/v1/activity/unread", { signal, cache: "no-store" });
        return res.ok ? res.json() : { count: 0, hasUnread: false };
    });
    const activityUnread = activityUnreadRead?.value?.count || 0;
    const setView = name => setViewParams(name === "feed" ? { view: "feed" } : {}, { replace: true });
    const [panel, setPanel] = useState(null);
    const trigger = useRef(null);
    const navigate = useNavigate();
    function closePanel() {
        setPanel(null);
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
    const [storyMode, setStoryMode] = useState(false);
    useEffect(() => {
        if (viewParams.get("camera") !== "story") return;
        setStoryMode(true);
        setPanel("camera");
        const next = new URLSearchParams(viewParams);
        next.delete("camera");
        setViewParams(next, { replace: true });
    }, [viewParams, setViewParams]);
    function open(name, button) {
        if (name === "camera") setStoryMode(false);
        // Keep one history entry above Chats, even after many sideways swipes.
        if (phone && showTabs && !panel && !hasMobileLayer() && ["inbox", "feed", "activity", "profile"].includes(name)) {
            if (name === "inbox") setActiveTab("meet");
            if (currentTab === name) return;
            const fromChats = currentTab === "inbox" || Boolean(location.state?.fromChats);
            if (name === "inbox") {
                if (fromChats) navigate(-1);
                else setView("inbox");
            } else {
                setViewParams({ view: name }, {
                    replace: currentTab !== "inbox",
                    state: { fromChats, fromApp: fromChats || Boolean(location.state?.fromApp) }
                });
            }
            return;
        }
        if (name === "groups") setManageId(null);
        if (["profile", "activity", "settings", "reports", "review"].includes(name)) {
            setPanel(null);
            const already = (name === "profile" && isOwnProfile) || (name === "activity" && isActivityView)
                || (name === "settings" && isSettingsView) || (name === "reports" && isReportsView)
                || (name === "review" && isReviewView);
            if (!already) setViewParams({ view: name }, { replace: hasMobileLayer(), state: { fromApp: true } });
            return;
        }
        if (name === "inbox" || name === "feed") {
            setView(name);
            setPanel(null);
            if (name === "inbox") setActiveTab("meet");
        } else {
            trigger.current = button;
            setPanel(name);
        }
    }
    function manageGroup(id, button) {
        trigger.current = button;
        setManageId(id);
        setPanel("groups");
    }
    function selectGroup(id) {
        setPanel(null);
        setActiveTab("meet");
        if (groupId !== id) setViewParams({ group: id }, {
            replace: hasMobileLayer() || Boolean(groupId || selectedUser),
            state: { fromInbox: groupId || selectedUser ? Boolean(location.state?.fromInbox) : view === "inbox" && !hasSubView && !selectedUser }
        });
    }
    function backFromGroup() {
        if (location.state?.fromInbox) navigate(-1);
        else setView("inbox");
        setActiveTab("meet");
        requestAnimationFrame(() => {
            const row = Array.from(document.querySelectorAll("[data-group]")).find(el => el.dataset.group === groupId);
            (row || document.querySelector(".inbox-options"))?.focus({ preventScroll: true });
        });
    }
    function findPeople() {
        setView("inbox");
        setActiveTab("meet");
        setDiscoverQuery("");
        requestAnimationFrame(() => document.querySelector(".people-search input")?.focus());
    }
    const [activeTab, setActiveTab] = useState("meet");
    useEffect(() => {
        if (location.state?.requests) {
            setActiveTab("requests");
            setDiscoverQuery("");
            setPanel(null);
        }
    }, [location.key, location.state]);
    const [actionError, setActionError] = useState("");
    const [drafts, setDrafts] = useState({});
    const activePeer = useRef(null);
    const { lastMessages, unreadCounts, inboxReady, summaryError, retryInbox } = useInbox(activePeer);
    const { messages, historyState, retryHistory, pagination } = useThreadHistory(selectedUser, peer => {
        if (activePeer.current !== peer) return;
        forgetPeer(peer);
        activePeer.current = null;
        setActiveChat(null);
        setSelectedUser(null);
        setActionError("This conversation is no longer available.");
    });
    useMessageExpiry(messages, lastMessages);
    const message = drafts[selectedUser] || "";
    const setMessage = text => setDrafts(previous => ({ ...previous, [selectedUser]: text }));
    const forgetPeer = id => {
        uploads.forget(String(id));
        outbox.forgetPeer(String(id));
        const omit = current => {
            const next = { ...current };
            delete next[id];
            return next;
        };
        evictThread(id);
        setDrafts(omit);
    };
    const [typingUsers, setTypingUsers] = useState({});
    const [presenceByUser, setPresenceByUser] = useState({});
    const [discoverQuery, setDiscoverQuery] = useState(location.state?.peopleSearch || "");

    const [connected, setConnected] = useState(socket.connected);
    const [setup, setSetup] = useState(null);
    const setupRef = useRef(null);
    const dismissSetup = useCallback(() => {
        setupRef.current?.controller.abort();
        setupRef.current = null;
        setSetup(null);
    }, []);
    const [inCallChat, setInCallChat] = useState(false);
    const [playbackKey, setPlaybackKey] = useState(0);
    const [remoteStreams, setRemoteStreams] = useState(null);

    // ---------------------------------------------------------

    useEffect(() => {
        const onTone = ({ kind, actor, tone, group }) => {
            // Foreground FCM already uses the user's Android channel sound.
            if (android && (document.hidden || getPushState() === "enabled")) return;
            if (group && !document.hidden && new URLSearchParams(window.location.search).get("group") === group) return;
            if (kind === "message" && actor === String(activePeer.current) && !document.hidden) return;
            playNotificationSound(tone, user?.preferences?.notificationVolume);
        };
        socket.on("notificationTone", onTone);
        return () => socket.off("notificationTone", onTone);
    }, [user?.preferences?.notificationVolume]);

    useEffect(() => {
        const update = () => {
            setConnected(socket.connected);
            if (!socket.connected) setTypingUsers({});
        };
        socket.on("connect", update);
        socket.on("disconnect", update);
        update();
        return () => { socket.off("connect", update); socket.off("disconnect", update); };
    }, []);

    // -----------------------------------------------------
    //      useChatsocket
    // -----------------------------------------------------
    const handleMessageSent = useCallback(saved => recordMessage(saved, false), []);
    const uploads = useAttachmentQueue(user?.id);
    const outbox = useSendOutbox(user?.id, handleMessageSent, messages);
    const [sendError, setSendError] = useState("");
    useEffect(() => setSendError(""), [selectedUser, message]);

    // A suspended sender can miss the stop-typing event.
    const typingTimers = useRef(new Map());
    useEffect(() => {
        const timers = typingTimers.current;
        return () => {
            timers.forEach(clearTimeout);
            timers.clear();
        };
    }, []);
    const handleStopTyping = useCallback(({ senderId }) => {
        clearTimeout(typingTimers.current.get(senderId));
        typingTimers.current.delete(senderId);
        setTypingUsers(prev => ({ ...prev, [senderId]: false }));
    }, []);
    const handleTyping = useCallback(({ senderId }) => {
        clearTimeout(typingTimers.current.get(senderId));
        typingTimers.current.set(senderId, setTimeout(() => handleStopTyping({ senderId }), 5000));
        setTypingUsers(prev => ({ ...prev, [senderId]: true }));
    }, [handleStopTyping]);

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
            onTyping: handleTyping,
            onStopTyping: handleStopTyping,
            onPresenceUpdated: handlePresenceUpdated
        }
    );

    // --------------------------------------------------------------------
    //          useWebRTC
    // --------------------------------------------------------------------

    const {prepare, confirm, cancelAttempt, sendIceCandidate, sendIceRestartOffer, sendIceRestartAnswer,
        endCall: sendSocketEndCall, setCallHandlers} = useCallChannel(user?.id);
        
    const [audibleInvite, setAudibleInvite] = useState(null);
    const [incomingId, setIncomingId] = useState(null);
    const [callNotice, setCallNotice] = useState("");

    const handleMediaCleanup = useCallback(() => {
        sendSocketEndCall();
        setInCallChat(false);
        setIncomingId(null);
        setAudibleInvite(null);
        dismissSetup();
        setRemoteStreams(null);
    }, [dismissSetup, sendSocketEndCall]);

    const {
        callPeer, peerConnectionRef,
        localStreamRef,
        remoteOfferRef,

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
        initiateIceRestart,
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
        onRemoteStream: setRemoteStreams,
        onCallCleanup: handleMediaCleanup
    });

    const handleConnectionRemoved = payload => {
        forgetPeer(payload?.userId);
        if (setupRef.current?.peer === payload?.userId) dismissSetup();
        if ([caller, callPeer.current].some(id => id && String(id) === String(payload?.userId))) cleanupCall();
        if (activePeer.current && String(payload?.userId) === String(activePeer.current)) {
            activePeer.current = null;
            setActiveChat(null);
            setSelectedUser(null);
        }
    };
    const { connections, incoming, outgoing, refresh: refreshConnections, pendingCount, loading: connectionsLoading, error: connectionsError, request: sendConnectionRequest, accept: acceptConnection, reject: rejectConnection, remove: removeConnection } = useConnections({
        onConnectionRemoved: handleConnectionRemoved
    });
    const looking = activeTab === "meet" && view === "inbox" && Boolean(normalize(discoverQuery));
    const directory = useDiscoverUsers(discoverQuery, looking);
    const { refresh: refreshDiscover, revoke: revokeDiscover } = directory;
    useEffect(() => {
        if (!looking) return;
        const refresh = () => { if (!document.hidden) refreshDiscover(); };
        socket.on("connectionRequestChanged", refresh);
        socket.on("connectionRequestReceived", refresh);
        socket.on("connectionAccepted", refresh);
        socket.on("connectionRemoved", revokeDiscover);
        socket.on("safetyChanged", revokeDiscover);
        socket.on("directoryChanged", revokeDiscover);
        socket.on("connect", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            socket.off("connectionRequestChanged", refresh);
            socket.off("connectionRequestReceived", refresh);
            socket.off("connectionAccepted", refresh);
            socket.off("connectionRemoved", revokeDiscover);
            socket.off("safetyChanged", revokeDiscover);
            socket.off("directoryChanged", revokeDiscover); socket.off("connect", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [looking, refreshDiscover, revokeDiscover]);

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

                setIncomingId(callData.callId);
                setCaller(callData.callerId);
                setCallType(callData.callType);
                setCallStatus("incoming");
            },

            onWebRing: ({ callId }) => { if (!android || getPushState() !== "enabled") setAudibleInvite(callId); },
            onCallAnswered: handleCallAnswered,
            onIceCandidate: handleRemoteIceCandidate,
            onCallEnded: ({reason}) => {
                handleCallEnded();
                const notices = { declined: "Call declined.", answered_elsewhere:"Call answered on another device.", unanswered:"No answer.",
                    disconnected:"The call disconnected." };
                setCallNotice(notices[reason] || "");
            },

            onIceRestartOffer: handleIceRestartOffer,
            onIceRestartAnswer: handleIceRestartAnswer,
        });
    }, [
        setCallHandlers, remoteOfferRef, peerConnectionRef, dismissSetup, setCaller, setCallType, setCallStatus,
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
        if (setup && !setup.incoming && setup.peer !== selectedUser) dismissSetup();
    }, [setup, selectedUser, dismissSetup]);

    const callerUserData = connections.find((connection) => String(connection.userId) === String(caller)) || onlineUsers.find((onlineUser) => String(onlineUser.userId) === String(caller));

    const callerUsername = callerUserData?.username || caller;
    const callerUserPicture = callerUserData?.profilePicture || "";


    const sendMessage = ({ stickerId, replyTo }) => {

        if ((!stickerId && !message.trim()) || !selectedUser) {
            return;
        }

        const messageText = stickerId ? "Sticker" : message.trim();

        if (emitStopTyping) {
            emitStopTyping(selectedUser);
        }


        const error = outbox.enqueue(String(selectedUser), messageText, null, { stickerId, replyTo });
        if (error) { setSendError(error); return; }
        setSendError("");
        if (!stickerId) setMessage("");
        return true;
    };

    useEffect(() => {
        socket.on("disconnect", cleanupCall);
        window.addEventListener("pagehide", cleanupCall);
        return () => {
            socket.off("disconnect", cleanupCall);
            window.removeEventListener("pagehide", cleanupCall);
            cleanupCall();
        };
    }, [cleanupCall]);

    const answered = callStatus === "answered";
    const health = useCallHealth(answered, peerConnectionRef);
    useEffect(() => {
        if (!answered) return;
        const pc = peerConnectionRef.current;
        if (!pc) return;
        const waiting = () => peerConnectionRef.current === pc && !networkReady(pc);
        const retry = setTimeout(() => {
            if (waiting()) void initiateIceRestart();
        }, 10000);
        const timer = setTimeout(() => {
            if (!waiting()) return;
            cleanupCall();
            setCallNotice("Audio connection failed. Try another network or check the TURN relay.");
        }, 30000);
        return () => { clearTimeout(retry); clearTimeout(timer); };
    }, [answered, cleanupCall, peerConnectionRef, initiateIceRestart]);

    function openDeviceCheck(type, incoming = false) {
        const peer = incoming ? caller : selectedUser;
        if (!socket.connected) { setCallNotice("Reconnect to start a call."); return; }
        if (!peer || setupRef.current || peerConnectionRef.current) return;
        if (incoming ? callStatus !== "incoming" : callStatus !== "idle") return;
        setCallNotice("");
        if (incoming) finishIncoming(incomingId);
        const next = { type, incoming, peer, name: incoming ? callerUsername : selectedUsername,
            controller: new AbortController() };
        setupRef.current = next;
        setSetup(next);
    }

    useNativeDecision(callStatus === "incoming" && !setup ? incomingId : null, user?.id, callType, choice => {
        if (choice === "accept") openDeviceCheck(callType, true);
        else cleanupCall();
    });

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
            setCallStatus(check.incoming ? "answered" : "calling");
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

    async function retryAudio() {
        const pc = peerConnectionRef.current;
        const stream = localStreamRef.current;
        if (!pc || !stream) return;
        setPlaybackKey(key => key + 1);
        if (!networkReady(pc)) {
            void initiateIceRestart();
            return;
        }
        await retryMicrophone(pc, stream, () => peerConnectionRef.current === pc &&
            localStreamRef.current === stream, options => navigator.mediaDevices.getUserMedia(options));
    }

    const endCall = cleanupCall;
    // The selected conversation can change while this connection stays live.
    const callId = callPeer.current || caller;
    const person = connections.find(item => String(item.userId) === String(callId)) ||
        onlineUsers.find(item => String(item.userId) === String(callId));
    const callName = person?.username || callId || "Call";
    function chatDuringCall() {
        setPanel(null);
        setInCallChat(true);
        if (callId && selectedUser !== callId) selectUser(callId);
    }
    useMobileBack(answered && !inCallChat, chatDuringCall);
    function switchLens() {
        const pc = peerConnectionRef.current, stream = localStreamRef.current;
        return flipCamera(pc, stream, () => pc === peerConnectionRef.current && stream === localStreamRef.current);
    }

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
    const enrichedIncoming = incoming.map(enrichWithPresence).sort(sortByPresence);
    const enrichedOutgoing = outgoing.map(enrichWithPresence).sort(sortByPresence);

    async function refreshList() {
        setActionError("");
        await Promise.all([refreshConnections(), retryInbox(), groupInbox.retry(), looking && refreshDiscover()]);
    }
    async function markAllRead() {
        try {
            const response = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/messages/read-all", {
                method: "PUT", signal: AbortSignal.timeout(20000)
            });
            if (!response.ok) throw new Error("Could not mark conversations as read.");
        } finally {
            // Refetch even on partial failure. A new message can arrive during the write.
            await Promise.all([retryInbox(), groupInbox.retry()]);
        }
    }

    const handleConnectionAction = async (action, item, fromProfile = false) => {
        setActionError("");
        const { userId, connectionId } = item;
        try {
            if (action === "request") await sendConnectionRequest(userId);
            if (action === "accept") await acceptConnection(connectionId);
            if (action === "reject") await rejectConnection(connectionId);
            if (action === "cancel") await removeConnection(connectionId, "pending");
            if (action === "remove") await removeConnection(connectionId, "accepted");
        } catch (error) {
            refreshConnections();
            if (fromProfile) throw error;
            setActionError(error.message || "Could not update the connection.");
        }
    };

    // The URL names a profile. A conversation is restored from this history entry
    // only if the signed-in user's accepted connections still contain the peer.
    function openProfile(id) {
        if (id === user?.id || id === "me") {
            if (!isOwnProfile) setViewParams({ view: "profile" }, { replace: hasMobileLayer(), state: { fromApp: true } });
            return;
        }
        if (profileId === id) return;
        const state = { fromApp: true, ...(looking && { peopleSearch: discoverQuery }) };
        setViewParams({ user: id }, { replace: hasMobileLayer(), state });
    }
    function backFromProfile() {
        if (location.state?.fromApp) navigate(-1);
        else setView("inbox");
    }
    function selectUser(userId) {
        const switching = Boolean(selectedUser || groupId);
        const fromInbox = switching ? Boolean(location.state?.fromInbox) : view === "inbox" && !hasSubView;
        setViewParams({}, {
            replace: switching || hasMobileLayer(),
            state: { chatPeer: String(userId), fromInbox }
        });
    }
    const activate = useEffectEvent(async userId => {
        if (activePeer.current === userId) return;
        if (activePeer.current) emitStopTyping?.(activePeer.current);
        activePeer.current = userId;
        setSelectedUser(userId);
        setActiveChat(userId);
        if (inboxReady && !unreadCounts[userId]) return;
        markRead(userId);
        markMessagesRead?.(userId);
        try {
            const res = await authFetch(`${import.meta.env.VITE_API_URL}/api/messages/read/${userId}`, { method: "PUT" });
            if (!res.ok) throw new Error("Read update failed");
        } catch { retryInbox(); }
    });
    const deactivate = useEffectEvent(() => {
        if (!activePeer.current) return;
        emitStopTyping(activePeer.current);
        activePeer.current = null;
        setActiveChat(null);
        setSelectedUser(null);
    });
    const chatPeer = view === "inbox" && !groupId && !hasSubView ? location.state?.chatPeer : null;
    const canOpen = Boolean(chatPeer && connections.some(person => person.userId === chatPeer));
    const previousProfile = useRef(null);
    useEffect(() => {
        if (canOpen) activate(chatPeer);
        else deactivate();
        if (!groupId && !showingProfile && !chatPeer && previousProfile.current && view === "inbox") {
            const previous = previousProfile.current;
            if (/^[a-f0-9]{24}$/.test(previous)) {
                document.querySelector(`[data-profile="${previous}"]`)?.focus({ preventScroll: true });
            }
        }
        previousProfile.current = profileId;
    }, [canOpen, chatPeer, profileId, showingProfile, groupId, view]);
    const handleBackToSidebar = () => {
        const previous = activePeer.current;
        if (location.state?.fromInbox) navigate(-1);
        else setView("inbox");
        requestAnimationFrame(() => document.querySelector(`.inbox-row[data-peer="${previous}"]`)?.focus());
    };

    const detail = Boolean(canOpen || groupId || hasSubView);
    const postOpen = view === "feed" && viewParams.has("post");
    const showTabs = !postOpen && (!detail || isOwnProfile || isActivityView);
    const currentTab = isOwnProfile ? "profile" : isActivityView ? "activity" : view;
    const mobileTab = phone && showTabs ? currentTab : null;
    const { frame, pages } = useTabSwipe(mobileTab, open, !panel && !setup && callStatus === "idle");
    const ownSurface = Boolean(mobileTab) || isOwnProfile;
    const surfaces = {
        inbox: <Sidebar groups={{ inbox: groupInbox, current: groupId, select: selectGroup, manage: manageGroup }}
                onOpen={open} activeTab={activeTab}
                setActiveTab={tab => { setActiveTab(tab); setActionError(""); }}
                users={enrichedConnections} incoming={enrichedIncoming} outgoing={enrichedOutgoing}
                selectedUser={selectedUser} onSelectUser={selectUser} onProfile={openProfile} profileId={profileId}
                directory={directory} searchText={discoverQuery} setSearchText={setDiscoverQuery}
                lastMessages={lastMessages} unreadCounts={unreadCounts} typingUsers={typingUsers}
                onAction={handleConnectionAction} loading={connectionsLoading}
                error={actionError || connectionsError || (activeTab !== "requests" ? summaryError : "")}
                pendingSends={outbox.items} drafts={drafts} onRetry={refreshList} onMarkAll={markAllRead}
                pendingCount={pendingCount}
            />,
        feed: <Suspense fallback={<p role="status">Loading feed…</p>}>
                <CommunityFeed viewer={user.id} onCamera={() => { setStoryMode(true); setPanel("camera"); }} onFind={findPeople} onProfile={openProfile}/>
            </Suspense>,
        profile: <Suspense fallback={<main className="person-view" role="status">Opening profile…</main>}>
                <UserProfileView preview={Boolean(mobileTab && mobileTab !== "profile")} key={ownSurface ? "me" : profileId} id={ownSurface ? "me" : profileId}
                    isOwner={ownSurface} connected={connected} onBack={backFromProfile}
                    onAction={handleConnectionAction} onMessage={selectUser} onOpen={open}
                    onBlocked={() => { setView("inbox"); revokeDiscover(); }}/>
            </Suspense>,
        activity: <Suspense fallback={<main className="activity-view" role="status">Opening activity…</main>}>
                <ActivityInbox preview={!isActivityView} onBack={backFromProfile} onProfile={openProfile} onGroup={selectGroup} onOpen={open}/>
            </Suspense>,
    };
    return (
        <div ref={frame} className={`chat-page ${detail ? "mobile-chat-open" : "mobile-sidebar-open"}`}
            data-tabs={showTabs} data-in-call={answered && inCallChat}>
            <ProfileMenu user={user} onOpen={open} active={panel || (isOwnProfile ? "profile" : isActivityView ? "activity" : (isSettingsView || isReportsView || isReviewView) ? "settings" : view)} connected={connected}
                unread={groupInbox.total + Object.values(unreadCounts).reduce((total, count) => total + count, 0)}
                activityUnread={activityUnread} />
            <Suspense fallback={<p className="call-result" role="status">Opening…</p>}>
                {panel === "camera" && <CameraDialog storyMode={storyMode} groups={groupInbox}
                    onGroup={(thread, blob) => {
                        uploads.enqueue({ thread, kind: "photo", blob });
                        selectGroup(thread.id);
                    }} contacts={enrichedConnections} loading={connectionsLoading}
                    error={connectionsError} onRetry={refreshConnections} connected={connected} onClose={closePanel}
                    onQueue={(peer, blob) => {
                        uploads.enqueue({ peer, kind: "photo", blob });
                        setPanel(null);
                        setActiveTab("meet");
                        setDiscoverQuery("");
                        selectUser(peer);
                    }}/>}
                {panel === "groups" && <GroupManager target={manageId} onSelect={selectGroup} contacts={enrichedConnections}
                    loading={connectionsLoading} error={connectionsError} onRetry={refreshConnections}
                    onRemoved={() => { closePanel(); if (groupId === manageId) setView("inbox"); }}
                    onClose={closePanel}/>}
            </Suspense>
            {android && <SharedSticker contacts={enrichedConnections} groups={groupInbox} onSend={job => {
                uploads.enqueue(job);
                setPanel(null);
                if (job.thread) selectGroup(job.thread.id);
                else selectUser(job.peer);
            }}/>}
            {panel === "logout" && <SignOutDialog onClose={closePanel}/>}
            {mobileTab ? <div className="tab-deck" data-moving={pages.length > 1}>
                {pages.map(name => <div className="tab-surface" data-page={name} key={name}
                    inert={name !== mobileTab}>{surfaces[name]}</div>)}
            </div> : view === "feed" ? surfaces.feed : <>
            {surfaces.inbox}
            {showingProfile ? surfaces.profile : isActivityView ? surfaces.activity : (isSettingsView || isReportsView || isReviewView) ? <Suspense fallback={<main className="settings-view" role="status">Opening settings…</main>}>
                <SettingsView owner={user.id} key={viewParams.get("view")} onBack={backFromProfile} onOpen={open}
                    initial={isReportsView ? "reports" : isReviewView ? "review" : ""} canReview={user.canReviewMessages}/>
            </Suspense> : groupId ? <Suspense fallback={<main className="group-thread" role="status">Opening group…</main>}>
                <GroupPane owner={user.id} outbox={outbox} uploads={uploads} key={groupId} id={groupId} onBack={backFromGroup} onManage={manageGroup} covered={Boolean(panel)}
                    connected={connected} />
            </Suspense> : <ChatWindow key={selectedUser || "empty"} onProfile={() => openProfile(selectedUser)}
                emptyActions={{ contact: enrichedConnections[0], onChat: selectUser, onFind: findPeople, onOpen: open }}
                selectedUser={selectedUser}
                headerUsername={selectedUsername}
                profilePicture={selectedUserPicture}
                outbox={outbox} sendError={sendError} pagination={pagination} connected={connected} historyState={historyState} retryHistory={retryHistory}
                onRemove={() => {
                    const peer = connections.find(item => String(item.userId) === String(selectedUser));
                    if (peer && window.confirm("Remove your connection with " + peer.username + "?")) handleConnectionAction("remove", peer);
                }}
                messages={messages}
                message={message}
                setMessage={setMessage}
                onSend={sendMessage}
                uploads={uploads}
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
            />}
            </>}

            {callNotice && <div className="call-result" role="status">{callNotice}
                <button type="button" aria-label="Dismiss call notice" onClick={() => setCallNotice("")}>×</button></div>}
            {setup && <CallDeviceCheck setup={setup} onJoin={joinPreparedCall}
                onCancel={() => setup.incoming ? endCall(setup.peer) : dismissSetup()} />}
            {callStatus === "calling" && <CallTone />}
            {callStatus === "incoming" && !setup && incomingId && audibleInvite === incomingId &&
                <CallTone incoming volume={user?.preferences?.notificationVolume} />}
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

            {answered &&
                callType === "audio" && (
                    <ConnectedCallOverlay
                        health={health}
                        onRetry={retryAudio}
                        caller={caller}
                        selectedUser={selectedUser}
                        displayName={callName} minimized={inCallChat} onChat={chatDuringCall}
                        profilePicture={person?.profilePicture}
                        callType={callType}
                        isMuted={isMuted}
                        onMute={toggleMute}
                        onEndCall={() => endCall(callPeer.current || caller)}
                    />
                )}
            {answered &&
                callType === "video" &&
                (
                    <VideoCall
                        audioStatus={health.status}
                        localStream={localStreamRef.current}
                        remoteStream={remoteStreams?.video}
                        picture={person?.profilePicture}
                        remoteUserName={callName} minimized={inCallChat} onChat={chatDuringCall} onFlip={switchLens}
                        isMuted={isMuted}
                        isCameraOff={isCameraOff}
                        onMute={toggleMute}
                        onCamera={toggleCamera}
                        onEndCall={() => endCall(callPeer.current || caller)}
                    />
                )
            }
            {answered && inCallChat && <div className="call-strip" role="group" aria-label="Ongoing call">
                <button type="button" onClick={() => setInCallChat(false)} aria-label="Return to call">
                    <Maximize2 size={17}/><span>{callName} · {callType === "video" ? "Video" : "Voice"} call</span>
                </button>
                <button type="button" onClick={toggleMute} aria-label={isMuted ? "Unmute" : "Mute"}>
                    {isMuted ? <MicOff size={19}/> : <Mic size={19}/>}
                </button>
                <button type="button" onClick={endCall} aria-label="End call"><PhoneOff size={19}/></button>
            </div>}
            {answered && <CallAudio key={playbackKey} stream={remoteStreams?.audio}/>}
        </div >
    );
}

export default Chat;

import { bindSocketSession } from "../auth/socketSession";
import { loadGroupPage } from "../components/groups/groupRequest";
import { resetGroups, watchGroupSummaries, syncGroupMessages, syncGroupInbox } from "./groups";
import socket from "../socket";
import { cache, refresh, discard, clearPrivateViews, forgetPeer, revokeSocial, removeContent, social } from "./client";
import { recordMessage, reactToMessage, receipts, expireChats, eraseMessages } from "./chat";

let peer = null;
export function activeChat(value) {
    peer = value ? String(value) : null;
}

// Keep these listeners alive on the linked post and story routes too.
export function observeSession() {
    let disconnected = false;
    const unbind = bindSocketSession(socket);
    const summaries = watchGroupSummaries(loadGroupPage);
    let syncedAt = -Infinity;
    function catchUp(force = false) {
        expireChats();
        // A resumed WebView can fire online, foreground and connect together.
        if (!force && performance.now() - syncedAt < 1000) return;
        syncedAt = performance.now();
        // Inactive queries are marked stale only. Attachments are immutable.
        cache.invalidateQueries({ predicate: q => {
            const [area] = q.queryKey;
            return (area === "me" && q.state.status === "error") || social.has(area) || ["thread", "inbox", "connections", "groups", "group"].includes(area);
        } }, { cancelRefetch: false });
    }
    function relationships() {
        refresh("connections");
        refresh("profile");
        refresh("activity");
    }
    function groupsChanged(id) {
        resetGroups(id);
    }
    function removed({ userId } = {}) {
        if (userId) forgetPeer(userId);
        clearPrivateViews();
    }
    function safety(event) {
        removed({ userId: event.detail });
    }
    function content({ kind, id, owner, deleted } = {}) {
        if (kind === "account") {
            removed({ userId: owner });
            return;
        }
        const mine = cache.getQueryData(["me"])?.id === owner;
        if (!mine && ["intro", "post", "profile"].includes(kind)) {
            if (kind === "intro" && deleted) discard({ queryKey: ["profile", owner] });
            else refresh("profile", owner);
        } else if (mine && ["intro", "post", "profile"].includes(kind)) {
            refresh("profile", "me");
        }
        if (kind === "intro") {
            if (deleted && !mine) discard({ queryKey: ["intro", owner] });
            else refresh("intro", mine ? "me" : owner);
            return;
        }
        if (deleted) return removeContent(kind, id);
        if (kind === "story") refresh("stories");
        if (kind === "post") {
            refresh("feed");
            refresh("posts", mine ? "me" : owner);
            if (mine) {
                refresh("post", id);
                refresh("saved");
            }
        }
        if (kind === "comment") {
            refresh("comments", id);
            if (mine) refresh("activity");
        }
        if (kind === "activity") {
            // An event can race the first fetch, before the query has data.
            const filter = { queryKey: ["activity"] };
            cache.cancelQueries(filter);
            cache.invalidateQueries(filter);
        }
    }
    const handlers = {
        connect_error: () => { disconnected = true; },
        disconnect: () => { disconnected = true; },
        connect: () => {
            if (disconnected) catchUp(true);
            disconnected = false;
        },
        messagesErased: eraseMessages,
        groupRosterChanged: id => refresh("groups", "roster", id),
        receiveMessage: message => recordMessage(message, true, peer),
        messageSent: message => recordMessage(message, false),
        "messages-read": ({ readerId, through }) => receipts(readerId, null, through),
        inboxReadChanged: () => { refresh("inbox"); syncGroupInbox(); },
        messageDelivered: ({ messageId, receiverId }) => receipts(receiverId, [messageId]),
        messagesDelivered: ({ messageIds = [], receiverId }) => receipts(receiverId, messageIds),
        messageReactionUpdated: reactToMessage,
        connectionRemoved: removed,
        connectionAccepted: () => { relationships(); refresh("inbox"); refresh("stories"); },
        connectionRequestReceived: relationships,
        connectionRequestChanged: relationships,
        presenceUpdated: ({ userId }) => refresh("profile", String(userId)),
        directoryChanged: () => { relationships(); groupsChanged(); revokeSocial(); },
        safetyChanged: () => removed(),
        groupsChanged,
        groupHistoryChanged: id => { syncGroupMessages(id); summaries.hint(id); },
        groupReadChanged: summaries.hint,
        contentChanged: content
    };
    for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler);
    const visible = () => { if (!document.hidden) expireChats(); };
    window.addEventListener("chatnova-safety", safety);
    const online = () => {
        if (!socket.connected) {
            disconnected = true;
            socket.connect();
        } else catchUp();
    };
    window.addEventListener("chatnova-resume", online);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    if (!socket.connected) socket.connect();
    return () => {
        for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler);
        window.removeEventListener("chatnova-safety", safety);
        window.removeEventListener("online", online);
        window.removeEventListener("chatnova-resume", online);
        document.removeEventListener("visibilitychange", visible);
        peer = null;
        summaries.stop();
        unbind();
        socket.disconnect();
    };
}

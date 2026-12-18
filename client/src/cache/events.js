import { bindSocketSession } from "../auth/socketSession";
import { loadGroupPage } from "../components/groups/groupRequest";
import { resetGroups, watchGroupSummaries, syncGroupMessages } from "./groups";
import socket from "../socket";
import { cache, refresh, discard, forgetPeer, revokeSocial, removeContent, social } from "./client";
import { recordMessage, reactToMessage, receipts, expireChats } from "./chat";

let peer = null;
export function activeChat(value) {
    peer = value ? String(value) : null;
}

// Keep these listeners alive on the linked post and story routes too.
export function observeSession() {
    let disconnected = false;
    const unbind = bindSocketSession(socket);
    const summaries = watchGroupSummaries(loadGroupPage);
    function catchUp() {
        expireChats();
        // Inactive queries are marked stale only. Attachments are immutable.
        cache.invalidateQueries({ predicate: q => {
            const [area] = q.queryKey;
            return social.has(area) || ["thread", "inbox", "connections", "groups", "group"].includes(area);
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
        groupsChanged();
        discard({ queryKey: ["stories"] });
        discard({ queryKey: ["media", "story"] });
        if (userId) {
            cache.cancelQueries({ queryKey: ["connections"] });
            cache.cancelQueries({ queryKey: ["inbox"] });
            forgetPeer(userId);
        }
        relationships();
        refresh("inbox");
    }
    function safety(event) {
        removed({ userId: event.detail });
        revokeSocial();
    }
    function content({ kind, id, owner, deleted } = {}) {
        if (kind === "account") {
            groupsChanged();
            forgetPeer(owner);
            revokeSocial();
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
        if (kind === "activity") refresh("activity");
    }
    const handlers = {
        disconnect: () => { disconnected = true; },
        connect: () => {
            if (disconnected) catchUp();
            disconnected = false;
        },
        receiveMessage: message => recordMessage(message, true, peer),
        messageSent: message => recordMessage(message, false),
        "messages-read": ({ readerId }) => receipts(readerId),
        messageDelivered: ({ messageId, receiverId }) => receipts(receiverId, [messageId]),
        messagesDelivered: ({ messageIds = [], receiverId }) => receipts(receiverId, messageIds),
        messageReactionUpdated: reactToMessage,
        connectionRemoved: removed,
        connectionAccepted: () => { relationships(); refresh("inbox"); refresh("stories"); },
        connectionRequestReceived: relationships,
        connectionRequestChanged: relationships,
        presenceUpdated: ({ userId }) => refresh("profile", String(userId)),
        directoryChanged: () => { relationships(); groupsChanged(); revokeSocial(); },
        safetyChanged: () => { relationships(); groupsChanged(); revokeSocial(); },
        groupsChanged,
        groupHistoryChanged: id => { syncGroupMessages(id); summaries.hint(id); },
        groupReadChanged: summaries.hint,
        contentChanged: content
    };
    for (const [event, handler] of Object.entries(handlers)) socket.on(event, handler);
    const visible = () => { if (!document.hidden) expireChats(); };
    window.addEventListener("chatnova-safety", safety);
    const online = () => { if (!disconnected) catchUp(); };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    if (!socket.connected) socket.connect();
    return () => {
        for (const [event, handler] of Object.entries(handlers)) socket.off(event, handler);
        window.removeEventListener("chatnova-safety", safety);
        window.removeEventListener("online", online);
        document.removeEventListener("visibilitychange", visible);
        peer = null;
        summaries.stop();
        unbind();
        socket.disconnect();
    };
}

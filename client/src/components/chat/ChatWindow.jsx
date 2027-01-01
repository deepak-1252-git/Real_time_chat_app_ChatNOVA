import { useWallpaper } from "../../hooks/useWallpaper";

import { useRef, useState } from "react";
import ContactDrawer from "./ContactDrawer";
import { useMessageActions } from "./useMessageActions";
import { pendingJobs, withUploads } from "./messageActions";
import { Timer } from "lucide-react";
import ChatHeader from "./ChatHeader";
import MessageList from "./MessageList";
import MessageInput from "./MessageInput";
import EmptyChat from "./EmptyChat";

function ChatWindow({
    emptyActions, headerUsername, onProfile,
    profilePicture,
    selectedUser,
    messages, outbox, sendError, pagination, connected, historyState, retryHistory, onRemove,
    message,
    setMessage,
    onSend, uploads,
    currentUserId,
    isOnline,
    lastSeen,
    bio,
    onAudioCall,
    onVideoCall,
    onBack,

    isTyping,
    onTyping,
    onStopTyping,
    onReact
}) {

    const wallpaper = useWallpaper(currentUserId, "dm", selectedUser);
    const [drawer, setDrawer] = useState(false);
    const actions = useMessageActions({ rows: messages, viewer: currentUserId, peer: selectedUser, onReact, pagination });
    const visible = withUploads(actions.rows, [
        ...uploads.items.filter(job => job.peer === selectedUser),
        ...pendingJobs(outbox, selectedUser)
    ], currentUserId);
    const infoButton = useRef(null);
    function closeDrawer() {
        setDrawer(false);
        requestAnimationFrame(() => infoButton.current?.focus());
    }
    if (!selectedUser) {
        return (
            <main className="chat-window">
                <EmptyChat {...emptyActions} />
            </main>
        );
    }

    return (<>
        <main className="chat-window" data-wallpaper={wallpaper.design}>

            {actions.header || <ChatHeader
                headerUsername={headerUsername}
                profilePicture={profilePicture}
                selectedUser={selectedUser}
                isOnline={isOnline}
                isTyping={isTyping}
                onBack={onBack} onInfo={() => setDrawer(v => !v)} drawerOpen={drawer} infoButton={infoButton}
                onProfile={onProfile}
                lastSeen={lastSeen}
                bio={bio}
                onAudioCall={onAudioCall}
                onVideoCall={onVideoCall}
            />}
            {actions.overlays}
            <div className="thread-retention"><Timer size={14} aria-hidden="true" /> Messages disappear after 72 hours</div>
            <MessageList pagination={pagination} key={selectedUser} historyState={historyState} retryHistory={retryHistory}
                messages={visible}
                currentUserId={currentUserId}
                actions={actions}
            />

            {sendError && <p role="alert" className="thread-status">{sendError}</p>}
            <MessageInput owner={currentUserId} connected={connected} key={`compose-${selectedUser}`}
                message={message}
                setMessage={setMessage}
                actions={actions} onQueue={(kind, blob, replyTo) => uploads.enqueue({ kind, blob, peer: selectedUser, replyTo })}
                onSend={onSend}
                recipientId={selectedUser?._id || selectedUser}
                onTyping={onTyping}
                onStopTyping={onStopTyping}
            />

        </main>
        {drawer && <ContactDrawer wallpaper={wallpaper} peer={selectedUser} name={headerUsername} picture={profilePicture} bio={bio}
            online={isOnline} onClose={closeDrawer} onRemove={onRemove}
            onProfile={() => { setDrawer(false); onProfile(); }} onCall={() => { setDrawer(false); onAudioCall(); }}/>}
    </>);
}

export default ChatWindow;
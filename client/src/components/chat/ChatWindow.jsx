
import { useRef, useState } from "react";
import ContactDrawer from "./ContactDrawer";
import PendingSends from "./PendingSends";
import { useMessageActions } from "./useMessageActions";
import { withUploads } from "./messageActions";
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

    const [drawer, setDrawer] = useState(false);
    const actions = useMessageActions({ rows: messages, viewer: currentUserId, peer: selectedUser, onReact });
    const visible = withUploads(messages, uploads.items.filter(job => job.peer === selectedUser), currentUserId);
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
        <main className="chat-window">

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
            <div className="thread-retention"><Timer size={14} aria-hidden="true" /> Messages disappear after 24 hours</div>
            <MessageList pagination={pagination} key={selectedUser} historyState={historyState} retryHistory={retryHistory}
                messages={visible}
                currentUserId={currentUserId}
                actions={actions}
            />

            <PendingSends items={outbox.items.filter(item => item.receiverId === String(selectedUser) &&
                !messages.some(m => m.senderId === currentUserId && m.clientMessageId === item.clientMessageId))}
                connected={connected} retry={outbox.retry} remove={outbox.remove} />
            {sendError && <p role="alert" className="thread-status">{sendError}</p>}
            {!connected && <p role="status" className="thread-offline">Reconnecting… Your draft is saved in this tab.</p>}
            <MessageInput connected={connected} key={`compose-${selectedUser}`}
                message={message}
                setMessage={setMessage}
                onQueue={(kind, blob) => uploads.enqueue({ kind, blob, peer: selectedUser })}
                onSend={onSend}
                recipientId={selectedUser?._id || selectedUser}
                onTyping={onTyping}
                onStopTyping={onStopTyping}
            />

        </main>
        {drawer && <ContactDrawer peer={selectedUser} name={headerUsername} picture={profilePicture} bio={bio}
            online={isOnline} onClose={closeDrawer} onRemove={onRemove}
            onProfile={() => { setDrawer(false); onProfile(); }} onCall={() => { setDrawer(false); onAudioCall(); }}/>}
    </>);
}

export default ChatWindow;
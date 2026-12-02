import { Timer } from "lucide-react";
import ChatHeader from "./ChatHeader";
import MessageList from "./MessageList";
import MessageInput from "./MessageInput";
import EmptyChat from "./EmptyChat";

function ChatWindow({
    headerUsername,
    profilePicture,
    selectedUser,
    messages, pagination, connected, historyState, retryHistory, onRemove,
    message,
    setMessage,
    onSend,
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

    if (!selectedUser) {
        return (
            <main className="chat-window">
                <EmptyChat />
            </main>
        );
    }

    return (
        <main className="chat-window">

            <ChatHeader
                headerUsername={headerUsername}
                profilePicture={profilePicture}
                selectedUser={selectedUser}
                isOnline={isOnline}
                isTyping={isTyping}
                onBack={onBack} onRemove={onRemove}
                lastSeen={lastSeen}
                bio={bio}
                onAudioCall={onAudioCall}
                onVideoCall={onVideoCall}
            />

            <div className="thread-retention"><Timer size={14} aria-hidden="true" /> Messages disappear after 24 hours</div>
            <MessageList pagination={pagination} key={selectedUser} historyState={historyState} retryHistory={retryHistory}
                messages={messages}
                currentUserId={currentUserId}
                onReact={onReact}
            />

            {!connected && <p role="status" className="thread-offline">Reconnecting… Your draft is saved in this tab.</p>}
            <MessageInput connected={connected} key={`compose-${selectedUser}`}
                message={message}
                setMessage={setMessage}
                onSend={onSend}
                recipientId={selectedUser?._id || selectedUser}
                onTyping={onTyping}
                onStopTyping={onStopTyping}
            />

        </main>
    );
}

export default ChatWindow;
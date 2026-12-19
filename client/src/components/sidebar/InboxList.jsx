import { sharedPostPath } from "../../auth/postLinks";
import { voiceTime } from "../chat/voiceRecording";
import GroupSection from "../groups/GroupSection";
import Avatar from "../globalcomp/Avatar";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function InboxList({ groups, users, selectedUser, onSelectUser, lastMessages, unreadCounts, typingUsers, drafts, pendingSends, query, loading, error, onFind, onRetry }) {
    return <div className="inbox-rows">
        <GroupSection {...groups} query={query} />
        {error && <div className="inbox-feedback" role="alert">{error} <button onClick={onRetry}>Retry</button></div>}
        {!users.length && !error && <div className="inbox-feedback" role="status">
            {loading ? "Loading conversations…" : query.trim() ? "No matching direct messages." : <>Your conversations will appear here.<button onClick={onFind}>Find people</button></>}
        </div>}
        {users.map(person => {
            const id = String(person.userId);
            const latest = lastMessages[id];
            const unread = unreadCounts[id] || 0;
            return <button type="button" className="inbox-row" key={id} data-peer={id}
                aria-current={String(selectedUser) === id ? "true" : undefined}
                onClick={() => onSelectUser(id)}>
                <Avatar src={person.profilePicture} name={person.username} size={46} className="user-avatar" isOnline={person.status === "online"} />
                <span className="inbox-copy"><strong>{person.username}</strong><span>{typingUsers[id] ? "Typing…" :
                    pendingSends.some(item => item.receiverId === id) ? "Pending send" : drafts[id] ? "Draft · " + drafts[id] : (latest?.photo ? "📷 Photo" : latest?.voiceMs ? "🎤 Voice " + voiceTime(Math.ceil(latest.voiceMs / 1000)) : sharedPostPath(latest?.message) ? "Shared a post" : latest?.message || "Start a conversation")}</span></span>
                <span className="inbox-meta">{latest && <time dateTime={latest.createdAt}>{time.format(new Date(latest.createdAt))}</time>}
                    {unread > 0 && <span className="inbox-count" aria-label={unread + " unread messages"}>{unread > 99 ? "99+" : unread}</span>}
                </span>
            </button>;
        })}
    </div>;
}

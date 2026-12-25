import { useInboxPreload } from "../../hooks/useInboxPreload";
import { sharedPostPath } from "../../auth/postLinks";
import { voiceTime } from "../chat/voiceRecording";
import GroupRow from "../groups/GroupSection";
import Avatar from "../globalcomp/Avatar";
import { conversations } from "./inboxModel";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function InboxList({ groups, users, selectedUser, onSelectUser, lastMessages, unreadCounts, typingUsers,
    drafts, pendingSends, query, loading, error, onFind, online }) {
    const rows = conversations(users, groups.inbox.rows, lastMessages, query, online);
    const warm = useInboxPreload(rows);
    const pending = new Set(pendingSends.map(item => String(item.receiverId)));
    return <>
        {!rows.length && !error && <div className="inbox-feedback" role="status">
            {loading || (!online && groups.inbox.busy) ? "Loading conversations…" :
                online ? "No matching connections online." : query.trim() ? "No matching chats or groups." :
                    <>Your conversations will appear here.<button onClick={onFind}>Find people</button></>}
        </div>}
        {rows.map(({ key, group, contact, last }) => {
            if (group) return <GroupRow key={key} group={group} warm={() => warm(key)} {...groups}/>;
            const id = String(contact.userId);
            const unread = unreadCounts[id] || 0;
            const preview = typingUsers[id] ? "Typing…" : pending.has(id) ? "Pending send" :
                drafts[id] ? "Draft · " + drafts[id] : last?.photo ? "📷 Photo" :
                last?.voiceMs ? "🎤 Voice " + voiceTime(Math.ceil(last.voiceMs / 1000)) :
                sharedPostPath(last?.message) ? "Shared a post" : last?.message || "Start a conversation";
            return <button type="button" className="inbox-row" key={key} data-peer={id}
                aria-current={String(selectedUser) === id ? "true" : undefined}
                onPointerEnter={() => warm(key)} onPointerDown={() => warm(key)} onFocus={() => warm(key)}
                onClick={() => onSelectUser(id)}>
                <Avatar src={contact.profilePicture} name={contact.username} size={44} className="user-avatar" isOnline={contact.status === "online"} />
                <span className="inbox-copy"><strong>{contact.username}</strong><span>{preview}</span></span>
                <span className="inbox-meta">{last && <time dateTime={last.createdAt}>{time.format(new Date(last.createdAt))}</time>}
                    {unread > 0 && <span className="inbox-count" aria-label={unread + " unread messages"}>{unread > 99 ? "99+" : unread}</span>}
                </span>
            </button>;
        })}
    </>;
}

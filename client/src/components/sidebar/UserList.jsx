import { useCallback } from "react";
import UserItem from "./UserItem";

function UserList({
    users = [],
    tab,
    selectedUser,
    onSelectUser, onProfile,
    lastMessages = {},
    unreadCounts = {},
    typingUsers = {},
    onAction,
    onScrollEnd,
    loading,
    error
}) {
    const handleScroll = useCallback((event) => {
        const el = event.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) onScrollEnd?.();
    }, [onScrollEnd]);

    const emptyText = tab === "online" ? "No users online" : tab === "meet" ? "No connections yet" : "No pending requests";
    const renderUser = (item, actionButtons = []) => {
        const canOpenChat = tab === "online" || tab === "meet";
        return <UserItem
            key={item.userId}
            user={item}
            isOnline={item.status === "online"}
            isSelected={String(selectedUser) === String(item.userId)}
            lastMessage={lastMessages[item.userId]}
            unreadCount={unreadCounts[item.userId] || 0}
            isTyping={typingUsers[String(item.userId)] === true}
            onClick={canOpenChat ? () => onSelectUser(item.userId) : undefined}
            onViewProfile={() => onProfile(item.userId)}
            actions={actionButtons}
        />;
    };

    return (
        <div className="user-list" onScroll={handleScroll}>
            {tab === "requests" ? <>
                {users.incoming?.length > 0 && <div className="connection-section-title">Incoming</div>}
                {users.incoming?.map((item) => renderUser(item, [
                    { label: "Accept", kind: "primary", onClick: () => onAction("accept", item) },
                    { label: "Reject", kind: "subtle", onClick: () => onAction("reject", item) }
                ]))}
                {users.outgoing?.length > 0 && <div className="connection-section-title">Sent</div>}
                {users.outgoing?.map((item) => renderUser(item, [
                    { label: "Cancel", kind: "subtle", onClick: () => onAction("cancel", item) }
                ]))}
                {!users.incoming?.length && !users.outgoing?.length && <p className="no-users">{emptyText}</p>}
            </> : users.length === 0 && !loading ? <p className="no-users">{emptyText}</p> : users.map((item) => {
                let actions = [];
                if (tab === "meet") {
                    actions = [{ label: "Remove", kind: "subtle", onClick: () => onAction("remove", item) }];
                }
                return renderUser(item, actions);
            })}
            {loading && <p className="connection-loading">Loading…</p>}
            {error && <p className="connection-error">{error}</p>}
        </div>
    );
}

export default UserList;

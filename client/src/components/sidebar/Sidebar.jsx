import { useState } from "react";
import { Settings, UsersRound } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import InboxList from "./InboxList";
import UserSearch from "./UserSearch";
import UserList from "./UserList";

const TABS = ["meet", "online", "discover", "requests"];

function Sidebar({
    activeTab, setActiveTab, users, selectedUser,
    onOpen, user, onSelectUser, searchText, setSearchText, lastMessages, unreadCounts,
    typingUsers, drafts, pendingSends, inboxQuery, setInboxQuery, onRetry, onAction, onScrollEnd, loading, error, pendingCount
}) {
    const [queries, setQueries] = useState({ online: "", requests: "" });
    const localQuery = (queries[activeTab] || "").trim().toLocaleLowerCase();
    const matches = item => (item.username || "").toLocaleLowerCase().includes(localQuery);
    const filtered = activeTab === "online" ? users.filter(matches) : activeTab === "requests" ?
        { incoming: users.incoming.filter(matches), outgoing: users.outgoing.filter(matches) } : users;
    return (
        <aside className="chat-sidebar">
            <header className="inbox-heading">
                <button className="mobile-self" aria-label="Your profile" onClick={e => onOpen("profile", e.currentTarget)}>
                    <Avatar src={user.profilePicture} name={user.username} size={32}/></button>
                <div className="inbox-title"><span className="inbox-wordmark"><i/>ChatNOVA</span>
                    <h1>{({ meet: "Your Inbox", online: "Online now", discover: "Find people", requests: "Requests" })[activeTab]}</h1></div>
                <button type="button" className="inbox-groups" onClick={e => onOpen("groups", e.currentTarget)}>
                    <UsersRound size={15}/> Groups</button>
                <button className="mobile-settings" aria-label="Settings" onClick={e => onOpen("settings", e.currentTarget)}><Settings size={16}/></button>
            </header>

            <div className="connection-tabs" role="tablist" aria-label="People">
                {TABS.map((tab) =>
                    <button key={tab} type="button" role="tab" tabIndex={activeTab === tab ? 0 : -1} aria-selected={activeTab === tab}
                        onKeyDown={event => {
                            const index = TABS.indexOf(tab);
                            const next = {
                                ArrowRight: (index + 1) % TABS.length, ArrowLeft: (index + TABS.length - 1) % TABS.length,
                                Home: 0, End: TABS.length - 1
                            }[event.key];
                            if (next === undefined) return;
                            event.preventDefault();
                            setActiveTab(TABS[next]);
                            event.currentTarget.parentElement.children[next].focus();
                        }} className={`connection-tab ${activeTab === tab ? "active" : ""}`} onClick={() => setActiveTab(tab)}>
                        {tab === "requests" && pendingCount > 0 && <span className="request-tab-badge">{pendingCount > 99 ? "99+" : pendingCount}</span>}
                        {tab === "meet" ? "Chats" : tab === "discover" ? "Find" : tab[0].toUpperCase() + tab.slice(1)}
                    </button>)}
            </div>

            {(activeTab === "discover" || activeTab === "requests") && <div className="inbox-follow-tools">
                <button type="button" className="inbox-groups" onClick={e => onOpen("follows", e.currentTarget)}>Manage follows</button>
            </div>}
            {activeTab === "meet" &&
                <UserSearch label="Search conversations"
                    searchText={inboxQuery}
                    setSearchText={setInboxQuery}
                />}

            {(activeTab === "online" || activeTab === "requests") &&
                <UserSearch label={activeTab === "online" ? "Search online contacts" : "Search requests"}
                    searchText={queries[activeTab]} setSearchText={value => setQueries(prev => ({ ...prev, [activeTab]: value }))}/>}
            {activeTab === "discover" &&
                <UserSearch
                    searchText={searchText}
                    setSearchText={setSearchText}
                />}

            {activeTab === "meet" ? <InboxList {...{ users, selectedUser, onSelectUser, lastMessages, unreadCounts, typingUsers, drafts, pendingSends, loading, error, onRetry }}
                query={inboxQuery} onFind={() => setActiveTab("discover")} /> : <UserList
                users={filtered}
                tab={activeTab}
                selectedUser={selectedUser}
                onSelectUser={onSelectUser}
                lastMessages={lastMessages}
                unreadCounts={unreadCounts}
                typingUsers={typingUsers}
                onAction={onAction}
                onScrollEnd={onScrollEnd}
                loading={loading}
                error={error}
            />}
        </aside>
    );
}

export default Sidebar;
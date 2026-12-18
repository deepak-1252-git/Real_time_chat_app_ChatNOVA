import { useRef, useState } from "react";
import { ListFilter, Search, Settings, UsersRound, X } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import InboxList from "./InboxList";
import UserSearch from "./UserSearch";
import PeopleResults from "./PeopleResults";
import "../../styles/people-search.css";
import UserList from "./UserList";

const TABS = ["meet", "online", "discover", "requests"];

function Sidebar({
    groups, activeTab, setActiveTab, users, selectedUser, profileId, onProfile, hasMore, onRetrySearch,
    onOpen, user, onSelectUser, searchText, setSearchText, lastMessages, unreadCounts,
    typingUsers, drafts, pendingSends, inboxQuery, setInboxQuery, onRetry, onAction, onScrollEnd, loading, error, pendingCount
}) {
    const search = useRef(null);
    const [filterTab, setFilterTab] = useState("");
    const [queries, setQueries] = useState({ online: "", requests: "" });
    const localQuery = (queries[activeTab] || "").trim().toLocaleLowerCase();
    const localFilter = activeTab === "meet" ? inboxQuery : queries[activeTab];
    const filtering = filterTab === activeTab || Boolean(localFilter);
    function toggleFilter() {
        if (filtering) {
            if (activeTab === "meet") setInboxQuery("");
            else setQueries(prev => ({ ...prev, [activeTab]: "" }));
            setFilterTab("");
        } else {
            setFilterTab(activeTab);
            requestAnimationFrame(() => search.current?.closest("aside")?.querySelector(".user-search input")?.focus());
        }
    }
    function discover() {
        setActiveTab("discover");
        search.current?.focus();
    }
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

            <div className="people-search">
                <div role="search" aria-label="People">
                    <Search size={17} aria-hidden="true"/>
                    <input type="search" ref={search} aria-label="Find people" autoComplete="off" spellCheck={false}
                        maxLength={80} placeholder="Find people" value={activeTab === "discover" ? searchText : ""}
                        onFocus={() => setActiveTab("discover")} onClick={discover}
                        onChange={e => { setActiveTab("discover"); setSearchText(e.target.value); }}
                        onKeyDown={event => {
                            if (event.key === "Escape") {
                                event.preventDefault();
                                setSearchText("");
                                setActiveTab("meet");
                                event.currentTarget.blur();
                            }
                            if (event.key === "Enter" && !event.nativeEvent.isComposing && activeTab === "discover" && users.length) {
                                onProfile(users[0].userId);
                            }
                        }}/>
                    {activeTab === "discover" && searchText && <button type="button" aria-label="Clear people search"
                        onClick={() => { setSearchText(""); search.current?.focus(); }}><X size={17}/></button>}
                </div>
                {activeTab !== "discover" && <button type="button" className="people-filter" aria-pressed={filtering}
                    aria-label={activeTab === "meet" ? "Filter chats" : activeTab === "online" ? "Filter online contacts" : "Filter requests"}
                    onClick={toggleFilter}><ListFilter size={18}/></button>}
            </div>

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
                        }} className={`connection-tab ${activeTab === tab ? "active" : ""}`} onClick={() => tab === "discover" ? discover() : setActiveTab(tab)}>
                        {tab === "requests" && pendingCount > 0 && <span className="request-tab-badge">{pendingCount > 99 ? "99+" : pendingCount}</span>}
                        {tab === "meet" ? "Chats" : tab === "discover" ? "Find" : tab[0].toUpperCase() + tab.slice(1)}
                    </button>)}
            </div>

            {filtering && activeTab === "meet" &&
                <UserSearch label="Search conversations"
                    searchText={inboxQuery}
                    setSearchText={setInboxQuery}
                />}

            {filtering && (activeTab === "online" || activeTab === "requests") &&
                <UserSearch label={activeTab === "online" ? "Search online contacts" : "Search requests"}
                    searchText={queries[activeTab]} setSearchText={value => setQueries(prev => ({ ...prev, [activeTab]: value }))}/>}
            {activeTab === "discover" ? <PeopleResults users={users} query={searchText}
                current={profileId} onOpen={onProfile} onMore={onScrollEnd} hasMore={hasMore}
                loading={loading} error={error} retry={onRetrySearch} /> :
                activeTab === "meet" ? <InboxList {...{ groups, users, selectedUser, onSelectUser, lastMessages, unreadCounts, typingUsers, drafts, pendingSends, loading, error, onRetry }}
                query={inboxQuery} onFind={discover} /> : <UserList
                users={filtered} onProfile={onProfile}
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
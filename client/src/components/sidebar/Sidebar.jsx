import { lazy, Suspense, useRef, useState } from "react";
import { UsersRound } from "lucide-react";
import InboxList from "./InboxList";
import UserSearch from "./UserSearch";
import UserList from "./UserList";

const FollowCenter = lazy(() => import("../follows/FollowCenter"));

const FollowingFeed = lazy(() => import("../social/FollowingFeed"));

const TABS = ["meet", "online", "discover", "requests"];

function Sidebar({
    activeTab, setActiveTab, users, selectedUser,
    onOpenGroups, onSelectUser, searchText, setSearchText, lastMessages, unreadCounts,
    typingUsers, drafts, pendingSends, inboxQuery, setInboxQuery, onRetry, onAction, onScrollEnd, loading, error, pendingCount
}) {
    const [followsOpen, setFollowsOpen] = useState(false);
    const followsTrigger = useRef(null);
    const [feedOpen, setFeedOpen] = useState(false);
    const feedTrigger = useRef(null);
    const sidebar = useRef(null);
    return (
        <aside className="chat-sidebar" ref={sidebar}>

            <header className="inbox-heading">
                <div className="inbox-topline">
                    <span className="inbox-wordmark"><i aria-hidden="true" />ChatNOVA</span>
                    <button type="button" className="inbox-groups inbox-feed" ref={feedTrigger} aria-haspopup="dialog"
                        onClick={() => setFeedOpen(true)}>Feed</button>
                    <button type="button" className="inbox-groups" onClick={onOpenGroups} aria-haspopup="dialog">
                        <UsersRound size={17} aria-hidden="true" /> Groups
                    </button>
                </div>
                <h2>{({ meet: "Your Inbox", online: "Online now", discover: "Find people", requests: "I/O Requests" })[activeTab]}</h2>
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
                <button type="button" className="inbox-groups" aria-haspopup="dialog" ref={followsTrigger}
                    onClick={() => setFollowsOpen(true)}>Manage follows</button>
            </div>}
            {feedOpen && <Suspense fallback={<p role="status">Opening feed…</p>}>
                <FollowingFeed onClose={() => { setFeedOpen(false); requestAnimationFrame(() => feedTrigger.current?.focus()); }}
                    onFind={() => {
                        setFeedOpen(false);
                        setActiveTab("discover");
                        requestAnimationFrame(() => sidebar.current?.querySelector('input[aria-label="Search people"]')?.focus());
                    }} />
            </Suspense>}
            {followsOpen && <Suspense fallback={<p role="status">Opening follows…</p>}>
                <FollowCenter onClose={() => { setFollowsOpen(false); requestAnimationFrame(() => followsTrigger.current?.focus()); }} />
            </Suspense>}
            {activeTab === "meet" &&
                <UserSearch label="Search conversations"
                    searchText={inboxQuery}
                    setSearchText={setInboxQuery}
                />}

            {activeTab === "discover" &&
                <UserSearch
                    searchText={searchText}
                    setSearchText={setSearchText}
                />}

            {activeTab === "meet" ? <InboxList {...{ users, selectedUser, onSelectUser, lastMessages, unreadCounts, typingUsers, drafts, pendingSends, loading, error, onRetry }}
                query={inboxQuery} onFind={() => setActiveTab("discover")} /> : <UserList
                users={users}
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
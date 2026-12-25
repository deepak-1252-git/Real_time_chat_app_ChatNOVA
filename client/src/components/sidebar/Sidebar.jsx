import { warmScrolledRows } from "../../hooks/useInboxPreload";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, RefreshCw, Search, X } from "lucide-react";
import { usePullToRefresh } from "../../hooks/usePullToRefresh";
import { newPeople, normalize } from "./inboxModel";
import InboxMenu from "./InboxMenu";
import InboxList from "./InboxList";
import Requests from "./UserList";
import PeopleResults from "./PeopleResults";
import "../../styles/people-search.css";
import "../../styles/inbox-navigation.css";

const chips = [["meet", "All"], ["online", "Online"], ["requests", "Requests"]];

export default function Sidebar({
    groups, activeTab, setActiveTab, users, incoming, outgoing, directory, profileId, onProfile,
    onOpen, searchText, setSearchText, onRetry, onMarkAll, onAction, loading, error, pendingCount, ...chat
}) {
    const search = useRef(null);
    const list = useRef(null);
    const [notice, setNotice] = useState("");
    const [failed, setFailed] = useState("");
    const [marking, setMarking] = useState(false);
    const term = normalize(searchText);
    const showPeople = activeTab === "meet" && Boolean(term);
    const count = pendingCount + groups.inbox.rows.filter(g => g.role === "invited").length;
    const people = showPeople ? newPeople(directory.users, users, term) : [];
    const issue = error || (groups.inbox.error && activeTab !== "online" ? "Couldn’t refresh groups." : "");
    const pull = usePullToRefresh(list, refreshList, activeTab);

    useEffect(() => {
        list.current.scrollTop = 0;
        setNotice("");
        setFailed("");
    }, [term, activeTab]);
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(""), 2600);
        return () => clearTimeout(timer);
    }, [notice]);

    async function refreshList() {
        setFailed("");
        try { await onRetry(); }
        catch { setFailed("Couldn’t refresh your inbox."); }
    }
    async function markAll() {
        if (marking) return;
        setMarking(true);
        setFailed("");
        setNotice("");
        try {
            await onMarkAll();
            setNotice("All conversations marked as read.");
        } catch { setFailed("Couldn’t mark all as read. Try again from Inbox options."); }
        finally { setMarking(false); }
    }

    return <aside className="chat-sidebar" aria-label="Inbox">
        <header className="inbox-heading">
            <h1>Chats</h1>
            <InboxMenu onCreate={button => onOpen("groups", button)} onRequests={() => {
                setSearchText("");
                setActiveTab("requests");
            }} onRead={markAll} marking={marking}/>
        </header>
        <div className="people-search">
            <div role="search" aria-label="Inbox search">
                <Search size={17} aria-hidden="true"/>
                <input type="search" ref={search} aria-label="Search chats, groups and people"
                    autoComplete="off" spellCheck={false} maxLength={80} value={searchText}
                    placeholder={activeTab === "meet" ? "Search chats, groups and people" :
                        activeTab === "online" ? "Search online contacts" : "Search requests"}
                    onChange={event => setSearchText(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === "Escape") {
                            event.preventDefault();
                            setSearchText("");
                            event.currentTarget.blur();
                        }
                        if (event.key === "Enter" && !event.nativeEvent.isComposing && term) {
                            event.preventDefault();
                            list.current.querySelector(".inbox-row, .request-person, .people-result")?.click();
                        }
                    }}/>
                {searchText && <button type="button" aria-label="Clear search"
                    onClick={() => { setSearchText(""); search.current.focus(); }}><X size={16}/></button>}
            </div>
        </div>
        <div className="inbox-chips" role="group" aria-label="Filter conversations">
            {chips.map(([id, label]) => <button type="button" key={id}
                aria-pressed={id === activeTab} onClick={() => setActiveTab(id)}>
                <span>{label}{id === "requests" && count > 0 &&
                    <b aria-label={count + " pending requests"}>{count > 99 ? "99+" : count}</b>}</span>
            </button>)}
        </div>
        <div ref={list} className="inbox-rows" aria-busy={pull.pending} onScroll={event => {
            const el = event.currentTarget;
            if (!showPeople) warmScrolledRows(el);
            if (showPeople && !directory.loading && !directory.error && directory.hasMore &&
                el.scrollHeight - el.scrollTop - el.clientHeight < 84) directory.loadMore();
        }}>
            {(pull.distance > 0 || pull.pending) && <div className="inbox-pull" role="status"
                style={{ height: pull.pending ? 40 : Math.floor(pull.distance * .55) }}>
                {pull.pending ? <RefreshCw size={16}/> : <ArrowDown size={16}/>}
                {pull.pending ? "Refreshing…" : pull.ready ? "Release to refresh" : "Pull to refresh"}
            </div>}
            {issue && <div className="inbox-feedback" role="alert">{issue} <button onClick={refreshList}>Retry</button></div>}
            {failed && !issue && <p className="inbox-notice" role="alert">{failed}</p>}
            {(notice || marking) && <p className="inbox-notice" role="status">{marking ? "Marking as read…" : notice}</p>}
            {activeTab === "requests" ?
                <Requests {...{ groups, incoming, outgoing, onAction, onProfile, loading }} query={searchText}/> :
                <InboxList {...chat} {...{ groups, users, loading }} error={issue} query={searchText}
                    online={activeTab === "online"} onFind={() => search.current?.focus()}/>}
            {showPeople && <PeopleResults users={people} current={profileId} onOpen={onProfile}
                onMore={directory.loadMore} hasMore={directory.hasMore} loading={directory.loading}
                error={directory.error} retry={directory.refresh}/>}
        </div>
    </aside>;
}

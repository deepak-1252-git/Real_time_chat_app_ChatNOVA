import { useCallback } from "react";
import { ChevronRight, UsersRound } from "lucide-react";
import Avatar from "../globalcomp/Avatar";

const states = { connected: "Connected", request_sent: "Requested", request_received: "Incoming request" };

export default function PeopleResults({ users, query, current, onOpen, onMore, hasMore, loading, error, retry }) {
    const scroll = useCallback(event => {
        const el = event.currentTarget;
        if (!loading && !error && hasMore && el.scrollHeight - el.scrollTop - el.clientHeight < 84) onMore();
    }, [loading, error, hasMore, onMore]);

    return <section className="people-results" aria-label="People results" onScroll={scroll}>
        <h2>{query.trim() ? "Search results" : "People on ChatNOVA"}</h2>
        {users.map(person => <button key={person.userId} type="button"
            className="people-result" data-profile={person.userId}
            aria-label={"View profile of " + person.username}
            aria-current={current === person.userId ? "page" : undefined}
            onClick={() => onOpen(person.userId)}>
            <Avatar src={person.profilePicture} name={person.username} isOnline={person.status === "online"} size={44}/>
            <span>
                <strong>{person.username}</strong>
                <small>{states[person.relation] || person.bio || "View profile"}</small>
            </span>
            <ChevronRight size={17} aria-hidden="true"/>
        </button>)}
        {loading && <p role="status">Looking for people…</p>}
        {!loading && error && <div role="alert"><p>{error}</p><button type="button" onClick={retry}>Try again</button></div>}
        {!error && !loading && !users.length && <div className="people-empty" role="status">
            <UsersRound aria-hidden="true" size={30}/>
            <strong>No people found</strong>
            <p>Try another username or check the spelling.</p>
        </div>}
        {!loading && !error && hasMore && <button className="people-more" type="button" onClick={onMore}>Show more people</button>}
    </section>;
}

import { useState } from "react";
import Avatar from "../globalcomp/Avatar";
import GroupRow from "../groups/GroupSection";
import { normalize } from "./inboxModel";

function RequestRow({ person, incoming, onAction, onProfile }) {
    const [busy, setBusy] = useState(false);
    async function respond(action) {
        if (busy) return;
        setBusy(true);
        try { await onAction(action, person); }
        finally { setBusy(false); }
    }
    return <div className="inbox-request">
        <button className="request-person" type="button" onClick={() => onProfile(person.userId)}
            data-profile={person.userId} aria-label={"View profile of " + person.username}>
            <Avatar src={person.profilePicture} name={person.username} size={36}/>
            <strong>{person.username}</strong>
        </button>
        {incoming && <button type="button" disabled={busy} className="request-decision accept"
            onClick={() => respond("accept")}><span>Accept</span></button>}
        <button type="button" disabled={busy} className="request-decision"
            onClick={() => respond(incoming ? "reject" : "cancel")}><span>{incoming ? "Reject" : "Cancel"}</span></button>
    </div>;
}

export default function Requests({ incoming, outgoing, groups, query, onAction, onProfile, loading }) {
    const term = normalize(query);
    const matches = person => person.username.toLowerCase().includes(term);
    const invites = groups.inbox.rows.filter(g => g.role === "invited" &&
        (g.name.toLowerCase().includes(term) || g.ownerName.toLowerCase().includes(term)));
    const received = incoming.filter(matches);
    const sent = outgoing.filter(matches);
    if (!invites.length && !received.length && !sent.length) {
        return <p className="inbox-feedback" role="status">{loading ? "Loading requests…" :
            term ? "No matching requests." : "No pending requests."}</p>;
    }
    return <section className="request-list" aria-label="Pending requests">
        {received.length > 0 && <h2>Incoming</h2>}
        {received.map(person => <RequestRow key={person.connectionId} {...{ person, onAction, onProfile }} incoming />)}
        {invites.length > 0 && <h2>Group invitations</h2>}
        {invites.map(group => <GroupRow key={group.id} group={group} {...groups}/>)}
        {sent.length > 0 && <h2>Sent</h2>}
        {sent.map(person => <RequestRow key={person.connectionId} {...{ person, onAction, onProfile }}/>)}
    </section>;
}

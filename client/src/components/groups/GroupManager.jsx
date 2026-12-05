import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, UsersRound, X } from "lucide-react";
import { groupRequest } from "./groupRequest";
import GroupThread from "./GroupThread";
import socket from "../../socket";
import "../../styles/groups.css";

function OwnerControls({ group, contacts, busy, action }) {
    const [peer, setPeer] = useState("");
    const options = contacts.filter(c => !group.seats.some(s => s.userId === c.userId));
    const selected = options.some(c => c.userId === peer) ? peer : "";
    const base = "/" + group.id;
    return <>
        <p className="group-meta">{1 + group.seats.filter(s => s.status === "member").length} joined · {group.seats.filter(s => s.status === "invited").length} invited</p>
        {group.seats.length > 0 && <ul className="group-roster">{group.seats.map(seat => <li key={seat.id}>
            <span><strong>{seat.username}</strong><small>{seat.status === "invited" ? "Invitation pending" : "Member"}</small></span>
            <button type="button" disabled={busy} onClick={() => {
                const pending = seat.status === "invited";
                if (window.confirm((pending ? "Cancel the invitation for " : "Remove ") + seat.username + "?")) {
                    action(base + "/seats/" + seat.id, "DELETE", pending ? "Invitation cancelled." : "Member removed.");
                }
            }}>{seat.status === "invited" ? "Cancel invite" : "Remove"}</button>
        </li>)}</ul>}
        {group.seats.length < 11 && <form className="group-form" onSubmit={e => {
            e.preventDefault();
            if (selected) action(base + "/invitations/" + selected, "PUT", "Invitation sent.");
        }}>
            <label>Invite a connection<select value={selected} onChange={e => setPeer(e.target.value)}>
                <option value="">{options.length ? "Choose a connection" : "No available connections"}</option>
                {options.map(c => <option key={c.userId} value={c.userId}>{c.username}</option>)}
            </select></label>
            <button type="submit" disabled={busy || !selected}>Invite</button>
        </form>}
        <button type="button" className="group-danger" disabled={busy} onClick={() => {
            if (window.confirm('Delete "' + group.name + '" for everyone?')) action(base, "DELETE", "Group deleted.");
        }}>Delete group</button>
    </>;
}

function GroupCard({ group, expanded, toggle, contacts, busy, action, openThread }) {
    const invited = group.role === "invited";
    const seat = "/" + group.id + "/seats/" + group.seatId;
    return <li className="group-card" data-group-id={group.id}>
        <button type="button" className="group-summary" aria-expanded={expanded} onClick={toggle}>
            <span className="group-avatar"><UsersRound size={19} aria-hidden="true" /></span>
            <span><strong>{group.name}</strong><small>{group.role === "owner" ? "You own this group" :
                (invited ? "Invitation from " : "Member · Owner ") + group.ownerName}</small></span>
            <ChevronDown size={18} aria-hidden="true" />
        </button>
        {expanded && <div className="group-details">
            {!invited && <button type="button" className="group-primary" onClick={() => openThread(group)}>Open conversation</button>}
            {group.role === "owner"
            ? <OwnerControls {...{ group, contacts, busy, action }} />
            : <div className="group-actions">
                {invited && <button type="button" className="group-primary" disabled={busy}
                    onClick={() => action(seat + "/join", "PUT", "You joined the group.")}>Join group</button>}
                <button type="button" disabled={busy} onClick={() => {
                    if (invited || window.confirm('Leave "' + group.name + '"?')) {
                        action(seat, "DELETE", invited ? "Invitation declined." : "You left the group.");
                    }
                }}>{invited ? "Decline" : "Leave group"}</button>
            </div>}</div>}
    </li>;
}

export default function GroupManager({ contacts, onClose }) {
    const dialog = useRef(null);
    const [thread, setThread] = useState(null);
    const returnGroup = useRef(null);
    function openThread(group) {
        returnGroup.current = group.id;
        setThread({ id: group.id, name: group.name, membership: group.seatId || group.id });
    }
    function backToGroups() {
        setThread(null);
        requestAnimationFrame(() => {
            const panel = dialog.current;
            const trigger = panel?.querySelector('[data-group-id="' + returnGroup.current + '"] .group-primary');
            (trigger || panel?.querySelector(".group-close"))?.focus();
        });
    }
    const read = useRef(null);
    const write = useRef(null);
    const [page, setPage] = useState({ groups: [], next: null });
    const [trail, setTrail] = useState([""]);
    const before = trail.at(-1);
    const [creating, setCreating] = useState(false);
    const [name, setName] = useState("");
    const [expanded, setExpanded] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const load = useCallback(async () => {
        read.current?.abort();
        const current = new AbortController();
        read.current = current;
        setLoading(true);
        try {
            const data = await groupRequest(before ? "?before=" + before : "", "GET", null, current.signal);
            if (!current.signal.aborted) { setPage(data); setError(""); }
        } catch (err) {
            if (!current.signal.aborted) { setPage({ groups: [], next: null }); setError(err.message || "Could not load groups."); }
        } finally { if (!current.signal.aborted) setLoading(false); }
    }, [before]);

    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => { el.close(); write.current?.abort(); };
    }, []);
    useEffect(() => {
        load();
        const events = ["connect", "groupsChanged", "connectionRemoved", "safetyChanged"];
        const changed = () => { load(); };
        const visible = () => { if (!document.hidden) load(); };
        for (const event of events) socket.on(event, changed);
        document.addEventListener("visibilitychange", visible);
        return () => {
            read.current?.abort();
            for (const event of events) socket.off(event, changed);
            document.removeEventListener("visibilitychange", visible);
        };
    }, [load]);

    async function action(path, method, message, body) {
        if (write.current) return;
        const current = new AbortController();
        write.current = current;
        setBusy(true); setError(""); setNotice("");
        try {
            const data = await groupRequest(path, method, body, current.signal);
            if (current.signal.aborted) return;
            setNotice(message);
            if (body) { setName(""); setCreating(false); setExpanded(data.id); setTrail([""]); }
            await load();
        } catch (err) {
            if (!current.signal.aborted) {
                await load();
                if (!current.signal.aborted) setError(err.message || "Could not save changes.");
            }
        } finally {
            write.current = null;
            if (!current.signal.aborted) setBusy(false);
        }
    }

    return <dialog ref={dialog} className="group-dialog" aria-labelledby="groups-heading" onCancel={e => { e.preventDefault(); onClose(); }}>
        <header><h2 id="groups-heading">{thread ? thread.name : "Private groups"}</h2>
            <button type="button" className="group-close" aria-label="Close groups" onClick={onClose}><X size={20} /></button></header>
        {thread ? <GroupThread key={thread.membership} thread={thread} onBack={backToGroups} /> : <>
        {creating ? <form className="group-create" onSubmit={e => { e.preventDefault(); if (name.trim()) action("", "POST", "Group ready.", { name: name.trim() }); }}>
            <label>Group name<input autoFocus maxLength={60} value={name} onChange={e => setName(e.target.value)} required /></label>
            <div className="group-actions"><button type="submit" className="group-primary" disabled={!name.trim() || busy}>Create group</button>
                <button type="button" disabled={busy} onClick={() => setCreating(false)}>Cancel</button></div>
        </form> : <button type="button" className="group-primary" disabled={busy} onClick={() => setCreating(true)}>New group</button>}
        {error && <p role="alert">{error} <button type="button" onClick={load}>Refresh</button></p>}
        {notice && <p className="group-notice" role="status">{notice}</p>}
        {loading && !page.groups.length && <p role="status">Loading groups…</p>}
        {!loading && !error && !page.groups.length && <p>{trail.length > 1 ? "No more groups on this page." : "Your groups and invitations will appear here."}</p>}
        <ul className="group-list">{page.groups.map(group => <GroupCard key={group.id} {...{ group, contacts, busy, action, openThread }}
            expanded={expanded === group.id} toggle={() => setExpanded(expanded === group.id ? null : group.id)} />)}</ul>
        {(trail.length > 1 || page.next) && <nav className="group-actions" aria-label="Group pages">
            <button type="button" disabled={trail.length === 1 || busy || loading} onClick={() => setTrail(t => t.slice(0, -1))}>Previous</button>
            <button type="button" disabled={!page.next || busy || loading} onClick={() => setTrail(t => [...t, page.next])}>Next</button>
        </nav>}
        </>}
    </dialog>;
}

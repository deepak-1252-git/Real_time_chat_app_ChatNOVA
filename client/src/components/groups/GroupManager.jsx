import GroupEdit from "./GroupEdit";
import GroupAvatar from "./GroupAvatar";
import { useDialogBack } from "../../hooks/useMobileBack";
import { useEffect, useRef, useState } from "react";
import { useGroupMembers } from "./useGroupMembers";
import { ArrowLeft, BellOff, Bell, Check, Search, X } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import { groupRequest } from "./groupRequest";
import { resetGroups } from "../../cache/groups";
import { usePrivateRead } from "../social/usePrivateRead";
import "../../styles/groups.css";

function OwnerControls({ group, contacts, busy, action, members }) {
    const [peer, setPeer] = useState("");
    const options = contacts.filter(c => !group.seats.some(s => s.userId === c.userId));
    const selected = options.some(c => c.userId === peer) ? peer : "";
    const base = "/" + group.id;
    return <>
        <GroupEdit key={group.name + ":" + group.icon} group={group} busy={busy} action={action}/>
        <h3>Members and invitations</h3>
        <p className="group-self">{group.ownerName} · You · Owner</p>
        {group.seats.length > 0 && <ul className="group-roster">{group.seats.map(seat => <li key={seat.id}>
            <span><strong>{seat.username}</strong><small>{seat.status === "invited" ? "Invitation pending" : members?.find(m => m.username === seat.username)?.online ? "Online" : "Member"}</small></span>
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
            <label>Add member<select value={selected} onChange={e => setPeer(e.target.value)}>
                <option value="">{options.length ? "Choose a connection" : "No available connections"}</option>
                {options.map(c => <option key={c.userId} value={c.userId}>{c.username}</option>)}
            </select></label>
            <button type="submit" disabled={busy || !selected}>Invite</button>
        </form>}
        <button type="button" className="group-danger" disabled={busy} onClick={() => {
            if (window.confirm('Delete "' + group.name + '" for everyone?')) action(base, "DELETE");
        }}>Delete group</button>
    </>;
}

function CreateGroup({ contacts, loading, error, onRetry, busy, action, onClose }) {
    const [name, setName] = useState("");
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState([]);
    const invitees = selected.filter(id => contacts.some(person => person.userId === id));
    const visible = contacts.filter(person => person.username.toLowerCase().includes(query.trim().toLowerCase()));
    const full = invitees.length >= 11;
    return <form className="group-create" onSubmit={event => {
        event.preventDefault();
        if (name.trim() && !busy && !loading && !error) action("", "POST", null, { name: name.trim(), invitees });
    }}>
        <label>Group name
            <input autoFocus type="text" maxLength={60} placeholder="Give your group a name"
                disabled={busy} value={name} onChange={e => setName(e.target.value)} required/>
        </label>
        <div className="invite-heading"><strong>Invite connections</strong><span aria-live="polite">{invitees.length} / 11</span></div>
        <small>Only people who accept your invitation can read the chat.</small>
        {error ? <p role="alert">{error} <button type="button" onClick={onRetry}>Retry</button></p> :
            loading ? <p role="status">Loading connections…</p> : !contacts.length ?
                <p>You can invite connections later from group details.</p> : <>
                <div className="invite-search"><Search size={16} aria-hidden="true"/>
                    <input type="search" placeholder="Search connections" aria-label="Search connections"
                        value={query} onChange={e => setQuery(e.target.value)}/></div>
                <div className="invite-list" role="group" aria-label="Choose connections">
                    {!visible.length && <p>No matching connections.</p>}
                    {visible.map(person => {
                        const id = person.userId;
                        const chosen = invitees.includes(id);
                        return <button key={id} className="invite-choice" aria-pressed={chosen}
                            type="button" disabled={busy || (full && !chosen)}
                            onClick={() => setSelected(chosen ? invitees.filter(entry => entry !== id) : [...invitees, id])}>
                            <Avatar name={person.username} src={person.profilePicture} size={34}/>
                            <strong>{person.username}</strong><span className="invite-check">{chosen && <Check size={15}/>}</span>
                        </button>;
                    })}
                </div>
            </>}
        <div className="group-actions">
            <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" className="group-primary" disabled={!name.trim() || busy || loading || Boolean(error)}>
                {busy ? "Creating…" : "Create group"}
            </button>
        </div>
    </form>;
}

function Members({ group, ...props }) {
    const membership = group.seatId || group.id;
    const { members, muted, error, retry } = useGroupMembers(group.id, membership);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    async function toggle() {
        setSaving(true);
        setFailed(false);
        try {
            await groupRequest("/" + group.id + "/mute", "PUT", { membership, muted: !muted }, AbortSignal.timeout(12000));
            await retry();
        } catch { setFailed(true); }
        finally { setSaving(false); }
    }
    return <>
        <button type="button" className="group-mute" disabled={saving || !members} aria-pressed={Boolean(muted)}
            onClick={toggle}>{muted ? <Bell size={17}/> : <BellOff size={17}/>}
            {muted ? "Unmute group" : "Mute group"}</button>
        {failed && <p role="alert">Couldn’t change group sounds. Try again.</p>}
        {error && <p role="alert">Members unavailable. <button type="button" onClick={() => retry()}>Retry</button></p>}
        {group.role === "owner" ? <OwnerControls group={group} members={members} {...props}/> :
            members && <>
                <h3>Members · {members.length}</h3>
                <ul className="group-roster">{members.map(person => <li key={person.username}>
                    <span><strong>{person.username}{person.mine ? " (you)" : ""}</strong>
                        <small>{person.owner ? "Owner" : "Member"}</small></span>
                    {person.online && <small className="member-online">Online</small>}
                </li>)}</ul>
            </>}
    </>;
}

function Details({ target, contacts, busy, action, onSelect }) {
    const [result, retry] = usePrivateRead(["groups", "detail", target], signal =>
        groupRequest("/" + target, "GET", null, signal));
    if (!result) return <p role="status">Loading group…</p>;
    const group = result.value;
    if (!group) return <p role="alert">{result.message || "Group unavailable."}
        {result.retry && <button type="button" onClick={retry}>Retry</button>}</p>;
    const invited = group.role === "invited";
    const seat = "/" + group.id + "/seats/" + group.seatId;
    return <section className="group-details">
        <div className="group-identity">
            <GroupAvatar group={group}/>
            <div><strong dir="auto">{group.name}</strong><small>{group.role === "owner" ? "You own this group" :
                (invited ? "Invitation from " : "Owner · ") + group.ownerName}</small></div>
        </div>
        {!invited && <button type="button" className="group-primary" disabled={busy}
            onClick={() => onSelect(group.id)}>Open conversation</button>}
        {!invited && <Members {...{ group, contacts, busy, action }}/>}
        {group.role !== "owner" &&
            <div className="group-actions">
                {invited && <button type="button" className="group-primary" disabled={busy}
                    onClick={() => action(seat + "/join", "PUT", "You joined the group.")}>Join group</button>}
                <button type="button" disabled={busy} onClick={() => {
                    if (invited || window.confirm('Leave "' + group.name + '"?')) action(seat, "DELETE");
                }}>{invited ? "Decline" : "Leave group"}</button>
            </div>}
    </section>;
}

export default function GroupManager({ target, contacts, onClose, onRemoved, onSelect, ...props }) {
    const dialog = useRef(null);
    const write = useRef(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState("");
    const [notice, setNotice] = useState("");
    useDialogBack(dialog);
    useEffect(() => {
        const el = dialog.current;
        el.showModal();
        return () => { el.close(); write.current?.abort(); };
    }, []);

    async function action(path, method, successMessage, body) {
        if (write.current) return;
        const current = new AbortController();
        write.current = current;
        setBusy(true);
        setProblem("");
        setNotice("");
        try {
            const signal = AbortSignal.any([current.signal, AbortSignal.timeout(method === "PATCH" ? 60000 : 18000)]);
            const data = await groupRequest(path, method, typeof body === "function" ? await body(signal) : body, signal);
            if (current.signal.aborted) return;
            const id = data?.id || target;
            resetGroups(id);
            if (method === "POST") onSelect(id);
            else if (successMessage) setNotice(successMessage);
            else onRemoved();
        } catch (err) {
            if (!current.signal.aborted) {
                if (target) resetGroups(target);
                setProblem(err.name === "TimeoutError" ? "Couldn’t confirm the change. Check Chats before trying again." :
                    err.message || "Could not save changes.");
            }
        } finally {
            write.current = null;
            if (!current.signal.aborted) setBusy(false);
        }
    }

    return <dialog ref={dialog} className={target ? "group-dialog group-page" : "group-dialog"} aria-labelledby="groups-heading"
        onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
        <header><h2 id="groups-heading">{target ? "Group details" : "New group"}</h2>
            <button type="button" disabled={busy} className="group-close" aria-label="Close group dialog" onClick={onClose}>
                {target ? <ArrowLeft size={21}/> : <X size={20}/>}
            </button>
        </header>
        {problem && <p role="alert">{problem}</p>}
        {notice && <p className="group-notice" role="status">{notice}</p>}
        {target ? <Details {...{ target, contacts, busy, action, onSelect }}/> :
            <CreateGroup {...props} {...{ contacts, busy, action, onClose }}/>}
    </dialog>;
}

import { useDialogBack, usePhone } from "../../hooks/useMobileBack";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Ban, Bell, Check, Clock3, Ellipsis, Flag, LogOut, MessageCircle, Pencil, Settings, UserMinus, UserPlus, Users, X } from "lucide-react";
import { snapshotFetch } from "../../cache/conditional";
import { httpError } from "../../cache/client";
import { usePrivateRead } from "../social/usePrivateRead";
import Avatar from "../globalcomp/Avatar";
import formatLastSeen from "../globalcomp/LastSeen";
import MuteAlerts from "../profilemenu/MuteAlerts";
import ProfileSafety from "../safety/ProfileSafety";
import EditProfileDialog from "./EditProfileDialog";
import ProfileGrid from "./ProfileGrid";
import "../../styles/people-profile.css";

async function readProfile(id, signal) {
    if (id !== "me" && !/^[a-f0-9]{24}$/.test(id)) throw Object.assign(new Error("Profile unavailable."), { status: 404 });
    const base = import.meta.env.VITE_API_URL || "";
    const response = await snapshotFetch(base + "/api/users/" + id + "/profile", { signal, cache: "no-store" });
    if (!response.ok) throw httpError(response, response.status === 404 ? "Profile unavailable." : "Could not load this profile.");
    return response.json();
}

function useProfileOptions() {
    const [open, setOpen] = useState(false);
    const root = useRef(null);
    const trigger = useRef(null);
    const phone = usePhone();

    useEffect(() => {
        if (!open || phone) return;
        function outside(event) { if (!root.current?.contains(event.target)) setOpen(false); }
        function escape(event) {
            if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
        }
        document.addEventListener("pointerdown", outside);
        document.addEventListener("focusin", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("focusin", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open, phone]);

    return { open, setOpen, root, trigger, phone };
}

function OptionsMenu({ phone, label, onClose, children }) {
    const dialog = useRef(null);
    useDialogBack(dialog, phone);
    useEffect(() => {
        if (!phone) return;
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, [phone]);

    if (!phone) return <div className="person-menu" role="group" aria-label={label}>{children}</div>;
    return <dialog ref={dialog} className="person-menu" aria-label={label}
        onCancel={event => { event.preventDefault(); onClose(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        {children}
    </dialog>;
}

function OwnerOptions({ onOpen }) {
    const { open, setOpen, root, trigger, phone } = useProfileOptions();
    function choose(target) {
        setOpen(false);
        onOpen?.(target, trigger.current);
    }

    return <div className="person-options" ref={root}>
        <button type="button" aria-label="Profile options" aria-expanded={open} ref={trigger}
            onClick={() => setOpen(!open)}><Ellipsis size={22}/></button>
        {open && <OptionsMenu phone={phone} onClose={() => setOpen(false)} label="Account actions">
            <button type="button" onClick={() => choose("settings")}><Settings size={17}/> Settings</button>
            <button type="button" className="person-danger" onClick={() => choose("logout")}><LogOut size={17}/> Sign out</button>
        </OptionsMenu>}
    </div>;
}

function ProfileOptions({ person, onRemove, onBlocked, busy }) {
    const { open, setOpen, root, trigger, phone } = useProfileOptions();
    const [action, setAction] = useState("");
    const dialog = useRef(null);
    useDialogBack(dialog, Boolean(action));
    useEffect(() => {
        if (!action) return;
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, [action]);

    function choose(value) { setOpen(false); setAction(value); }
    function dismiss() { setAction(""); trigger.current?.focus(); }
    return <div className="person-options" ref={root}>
        <button type="button" aria-label="Profile options" aria-expanded={open} ref={trigger}
            onClick={() => setOpen(!open)} disabled={busy}><Ellipsis size={22}/></button>
        {open && <OptionsMenu phone={phone} onClose={() => setOpen(false)} label="Profile actions">
            {person.relation === "connected" && <button type="button" onClick={() => choose("remove")}>
                <UserMinus size={17}/> Remove connection</button>}
            <button type="button" onClick={() => choose("alerts")}><Bell size={17}/> Alert sounds</button>
            <button type="button" onClick={() => choose("report")}><Flag size={17}/> Report account</button>
            <button type="button" className="person-danger" onClick={() => choose("block")}><Ban size={17}/> Block account</button>
        </OptionsMenu>}
        {action && <dialog ref={dialog} aria-labelledby="person-action-title" className="person-dialog"
            onCancel={event => { event.preventDefault(); dismiss(); }}>
            <header>
                <h2 id="person-action-title">{{ alerts: "Alert sounds", block: "Block account", report: "Report account", remove: "Remove connection" }[action]}</h2>
                <button type="button" aria-label="Close dialog" onClick={dismiss}><X size={18}/></button>
            </header>
            {action === "alerts" ? <MuteAlerts peer={person.userId}/> : action === "remove" ? <>
                <p>Remove your connection with <strong>{person.username}</strong>? You’ll need to reconnect to message, call or see each other’s stories.</p>
                <div className="person-actions">
                    <button type="button" onClick={dismiss}>Cancel</button>
                    <button type="button" className="person-danger" onClick={() => { dismiss(); onRemove(); }}>Confirm removal</button>
                </div>
            </> : <ProfileSafety user={person} initialMode={action} onCancel={dismiss} onClose={onBlocked}/>}
        </dialog>}
    </div>;
}

function Mutual({ mutual }) {
    return <div className="person-mutual">
        {mutual.count ? <span className="person-stack" aria-hidden="true">
            {mutual.preview.map(item => <Avatar key={item.username} name={item.username} src={item.profilePicture} size={28}/>)}
        </span> : <Users size={17} aria-hidden="true"/>}
        <div><strong>{mutual.count || "No"} mutual {mutual.count === 1 ? "connection" : "connections"}</strong>
            {mutual.count > 0 && <small>{mutual.preview.map(item => item.username).join(", ")}
                {mutual.count > mutual.preview.length && " +" + (mutual.count - mutual.preview.length)}</small>}
        </div>
    </div>;
}

function OwnerStats({ connections = 0, posts = 0 }) {
    return <dl className="person-stats" aria-label="Profile statistics">
        <div>
            <dd>{connections}</dd>
            <dt>{connections === 1 ? "Connection" : "Connections"}</dt>
        </div>
        <div>
            <dd>{posts}</dd>
            <dt>{posts === 1 ? "Post" : "Posts"}</dt>
        </div>
    </dl>;
}

export default function UserProfileView({ id, isOwner = false, connected, onBack, onAction, onMessage, onBlocked, onOpen }) {
    const owner = isOwner || id === "me";
    const profileKey = owner ? "me" : id;
    const [result, retry] = usePrivateRead(["profile", profileKey], signal => readProfile(profileKey, signal));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [editing, setEditing] = useState(false);
    const back = useRef(null);
    const editTrigger = useRef(null);
    const person = result?.value;
    useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
    async function change(action) {
        if (!person || busy || owner) return;
        setBusy(true);
        setError("");
        try {
            await onAction(action, person, true);
        } catch (err) {
            setError(err.message || "Could not update this connection.");
        } finally {
            await retry();
            setBusy(false);
        }
    }
    const online = owner ? (connected ?? person?.status === "online") : person?.status === "online";
    const presence = online ? "Online" : person?.lastSeen ? formatLastSeen(person.lastSeen) : person?.status ? "Offline" : "";
    return <main className="person-view" aria-label={owner ? "Your profile" : "User profile"}>
        <header className="person-bar">
            <button type="button" aria-label="Back from profile" ref={back} onClick={onBack}><ArrowLeft size={20}/></button>
            <strong>{owner ? "Your profile" : "Profile"}</strong>
            {person && (owner ? <OwnerOptions onOpen={onOpen}/>
                : <ProfileOptions person={person} onRemove={() => change("remove")} busy={busy} onBlocked={onBlocked}/>)}
        </header>
        {!person ? <div className="person-empty" role="status">
            <strong>{result?.message || "Loading profile…"}</strong>
            {result?.retry && <button type="button" onClick={retry}>Try again</button>}
        </div> : <div className="person-content">
            <section className="person-card" aria-label="About">
                <div className="person-cover" aria-hidden="true"/>
                <div className="person-body">
                    <div className="person-identity">
                        <div className="person-avatar">
                            <Avatar name={person.username} src={person.profilePicture} size={92} isOnline={online}/>
                        </div>
                        <div className="person-name">
                            <h1>{person.username}</h1>
                            {presence && <span className={online ? "person-online" : ""}>{presence}</span>}
                        </div>
                        <div className="person-actions" aria-live="polite" aria-busy={busy}>
                            {owner ? <button type="button" className="person-primary" ref={editTrigger} onClick={() => setEditing(true)}>
                                <Pencil size={16}/> Edit profile</button> : <>
                                {person.relation === "none" && <button type="button" className="person-primary" disabled={busy} onClick={() => change("request")}>
                                    <UserPlus size={17}/> Connect</button>}
                                {person.relation === "request_sent" && <>
                                    <span><Clock3 size={16}/> Requested</span>
                                    <button type="button" disabled={busy} onClick={() => change("cancel")}>Cancel</button>
                                </>}
                                {person.relation === "request_received" && <>
                                    <button type="button" disabled={busy} className="person-primary" onClick={() => change("accept")}><Check size={17}/> Accept</button>
                                    <button type="button" disabled={busy} onClick={() => change("reject")}>Reject</button>
                                </>}
                                {person.relation === "connected" && <button type="button" disabled={busy} className="person-primary"
                                    onClick={() => onMessage(person.userId)}><MessageCircle size={17}/> Message</button>}
                            </>}
                        </div>
                    </div>
                    {error && <p role="alert">{error}</p>}
                    {person.bio ? <p className="person-bio">{person.bio}</p>
                        : owner && <p className="person-bio person-bio-empty">Add a short bio so people know who you are.</p>}
                    {person.intro && <div className="person-intro">
                        <strong>Intro{owner && person.introAudience !== "everyone" ? " · Only me" : ""}</strong>
                        <p>{person.intro}</p>
                    </div>}
                    {owner ? <OwnerStats connections={person.connectionCount} posts={person.postCount}/>
                        : <Mutual mutual={person.mutual}/>}
                </div>
            </section>
            <ProfileGrid owner={owner ? "me" : person.userId} count={person.postCount}
                isOwner={owner} viewerId={person.userId} onChanged={retry}/>
            {owner && editing && <EditProfileDialog profile={person}
                onClose={() => { setEditing(false); editTrigger.current?.focus(); }} onSaved={retry}/>}
        </div>}
    </main>;
}

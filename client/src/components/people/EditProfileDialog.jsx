import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Camera, Check, Pencil, X } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import { saveProfile } from "../../cache/profile";
import { cache } from "../../cache/client";
import { useMobileBack } from "../../hooks/useMobileBack";
import Avatar from "../globalcomp/Avatar";
import Modal from "../media/Modal";
import ImageCropper from "../media/ImageCropper";
import { profileDraft } from "./profileDraft";

const square = [1, 1];

function CropAvatar({ file, onUse, onClose }) {
    const crop = useRef(null);
    const [view, setView] = useState({ zoom: 1 });
    const [ready, setReady] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function apply() {
        setBusy(true);
        try {
            onUse(await crop.current.exportPhoto());
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    }
    return <Modal label="Crop profile photo" className="person-dialog avatar-crop" onDismiss={() => !busy && onClose()}>
        <header><h2>Crop profile photo</h2>
            <button type="button" aria-label="Cancel crop" onClick={onClose} disabled={busy}><X size={20}/></button>
        </header>
        <div className="crop-circle">
            <ImageCropper ref={crop} ratio={square} file={file} tool="crop" view={view} onChange={setView}
                onReady={setReady} onError={setError} disabled={busy}/>
        </div>
        <p>Drag to position. Pinch or scroll to zoom.</p>
        {error && <p role="alert">{error}</p>}
        <div className="person-actions">
            <button type="button" onClick={() => setView({ zoom: 1 })} disabled={busy}>Reset</button>
            <button type="button" disabled={!ready || busy || !!error} onClick={apply}>Use photo</button>
        </div>
    </Modal>;
}

export default function OwnerIdentity({ profile, presence, online, onSaved }) {
    const [draft, setDraft] = useState(null);
    const [source, setSource] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    const root = useRef(null);
    const focus = useRef("");
    const editing = Boolean(draft);
    const fields = draft || profileDraft(profile);
    const preview = draft?.preview;
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
    useLayoutEffect(() => {
        if (!editing) return;
        const parent = root.current.closest(".person-view");
        if (parent) parent.scrollTop = 0;
        if (focus.current) root.current.querySelector(focus.current)?.focus({ preventScroll: true });
    }, [editing]);
    function cancel() {
        if (busy) return;
        setDraft(null);
        setError("");
    }
    useMobileBack(editing && !source, cancel);
    function edit(target) {
        setNotice("");
        setError("");
        focus.current = target;
        setDraft(profileDraft(profile));
    }
    function choose(event) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setNotice("");
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10000000) {
            setError("Choose a JPEG, PNG or WebP photo up to 10 MB.");
            return;
        }
        setError("");
        setSource(file);
    }
    function cropped(blob) {
        focus.current = "";
        setDraft({ ...fields, blob, preview: URL.createObjectURL(blob) });
        setSource(null);
    }
    async function save(event) {
        event.preventDefault();
        if (busy || !draft) return;
        const username = draft.username.trim();
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
            setError("Use 3–20 letters, digits or underscores for your username.");
            return;
        }
        const form = new FormData();
        if (username !== profile.username) form.append("username", username);
        const original = profileDraft(profile);
        if (draft.bio.trim() !== original.bio || draft.bioAudience !== original.bioAudience) {
            form.append("bio", draft.bio.trim());
            form.append("bioAudience", draft.bioAudience);
        }
        if (draft.blob) form.append("avatar", draft.blob, "avatar.jpg");
        if (![...form.keys()].length) return cancel();
        setBusy(true);
        setError("");
        try {
            const res = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/users/me", { method: "PUT", body: form });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.message || "Unable to save profile.");
            saveProfile(data.user);
            if (form.has("bio")) cache.setQueryData(["profile", "me"], old => old && ({
                ...old, intro: draft.bioAudience === "self" ? draft.bio.trim() : "", introAudience: "self"
            }));
            setDraft(null);
            setNotice("Profile saved.");
            onSaved();
        } catch (err) {
            setError(err.message || "Could not update your profile.");
        } finally { setBusy(false); }
    }

    return <form ref={root} className="owner-profile" onSubmit={save}
        onKeyDown={event => { if (event.key === "Escape" && !source) cancel(); }}>
        <div className="person-identity">
            <label className="person-avatar owner-avatar">
                <Avatar name={profile.username} src={preview || profile.profilePicture} size={92} isOnline={online}/>
                <span><Camera size={15}/></span>
                <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose profile picture"
                    onChange={choose} disabled={busy}/>
            </label>
            <div className="person-name">
                {editing ? <input aria-label="Username" autoComplete="username" disabled={busy} maxLength={20}
                    value={draft.username} onChange={e => setDraft({ ...draft, username: e.target.value })}/> :
                    <h1><button type="button" className="edit-name" onClick={() => edit("input[aria-label=Username]")}>
                        {profile.username} <Pencil size={15} aria-hidden="true"/>
                    </button></h1>}
                {presence && <span className={online ? "person-online" : ""}>{presence}</span>}
            </div>
        </div>
        {editing ? <>
            <textarea rows={3} maxLength={240} aria-label="Bio" placeholder="Add your bio" disabled={busy}
                value={draft.bio} onChange={e => setDraft({ ...draft, bio: e.target.value })}/>
            <div className="bio-meta">
                <select aria-label="Bio visibility" value={draft.bioAudience} disabled={busy}
                    onChange={e => setDraft({ ...draft, bioAudience: e.target.value })}>
                    <option value="everyone">Everyone signed in</option><option value="self">Only me</option>
                </select>
                <small>{draft.bio.length}/240</small>
            </div>
            <div className="person-actions save-profile">
                <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
                <button type="submit" className="person-primary" disabled={busy}><Check size={16}/>{busy ? "Saving…" : "Save"}</button>
            </div>
        </> : <button type="button" className="person-bio edit-bio" onClick={() => edit("textarea")}>
            {fields.bio || "Add a bio"} {fields.bioAudience === "self" && fields.bio && <small>Only me</small>}
        </button>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status" className="person-notice">{notice}</p>}
        {source && <CropAvatar file={source} onClose={() => setSource(null)} onUse={cropped}/>}
    </form>;
}

import { useDialogBack } from "../../hooks/useMobileBack";
import { useEffect, useId, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import { saveProfile } from "../../cache/profile";
import Avatar from "../globalcomp/Avatar";
import IntroEditor from "../social/IntroEditor";

export default function EditProfileDialog({ profile, onClose, onSaved }) {
    const dialog = useRef(null);
    useDialogBack(dialog);
    const nameId = useId();
    const bioId = useId();
    const [username, setUsername] = useState(profile?.username || "");
    const [bio, setBio] = useState(profile?.bio || "");
    const [saving, setSaving] = useState(false);
    const [avatarFile, setAvatarFile] = useState(null);
    const [avatarPreview, setAvatarPreview] = useState("");
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [introOpen, setIntroOpen] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        const node = dialog.current;
        node?.showModal();
        return () => node?.close();
    }, []);

    useEffect(() => {
        return () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); };
    }, [avatarPreview]);

    const busy = saving || uploadingAvatar;
    const trimmedUsername = username.trim();
    const trimmedBio = bio.trim();
    const unchanged = trimmedUsername === (profile?.username || "") && trimmedBio === (profile?.bio || "");

    function handleAvatarSelect(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const allowed = ["image/jpeg", "image/png", "image/webp"];
        if (!allowed.includes(file.type)) {
            setError("Please select a JPG, PNG, or WEBP image.");
            event.target.value = "";
            return;
        }
        if (file.size > 2 * 1024 * 1024) {
            setError("Image must be 2 MB or smaller.");
            event.target.value = "";
            return;
        }
        setError("");
        setNotice("");
        if (avatarPreview) URL.revokeObjectURL(avatarPreview);
        setAvatarFile(file);
        setAvatarPreview(URL.createObjectURL(file));
    }

    async function handleAvatarUpload() {
        if (!avatarFile || uploadingAvatar) return;
        setUploadingAvatar(true);
        setError("");
        setNotice("");
        try {
            const formData = new FormData();
            formData.append("avatar", avatarFile);
            const response = await authFetch(`${import.meta.env.VITE_API_URL || ""}/api/users/me/avatar`, {
                method: "POST",
                body: formData
            });
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || "Unable to upload profile picture");
            saveProfile(data.user);
            setAvatarFile(null);
            setAvatarPreview("");
            setNotice("Profile picture updated.");
            onSaved?.();
        } catch (err) {
            setError(err.message || "Unable to upload profile picture");
        } finally {
            setUploadingAvatar(false);
        }
    }

    async function handleSave(event) {
        event.preventDefault();
        if (busy || unchanged) return;
        if (!/^[A-Za-z0-9_]{3,20}$/.test(trimmedUsername)) {
            setError("Username must be 3–20 characters and contain only letters, numbers, or underscores.");
            return;
        }
        if (trimmedBio.length > 120) {
            setError("Bio must be 120 characters or fewer.");
            return;
        }
        const payload = {};
        if (trimmedUsername !== (profile?.username || "")) payload.username = trimmedUsername;
        if (trimmedBio !== (profile?.bio || "")) payload.bio = trimmedBio;

        setSaving(true);
        setError("");
        setNotice("");
        try {
            const response = await authFetch(`${import.meta.env.VITE_API_URL || ""}/api/users/me`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || "Unable to update profile");
            saveProfile(data.user);
            setUsername(data.user.username || "");
            setBio(data.user.bio || "");
            setNotice("Profile saved.");
            onSaved?.();
        } catch (err) {
            setError(err.message || "Unable to update profile");
        } finally {
            setSaving(false);
        }
    }

    const memberSince = profile?.createdAt
        ? new Date(profile.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
        : "";

    return <dialog ref={dialog} aria-labelledby="edit-profile-title" className="person-dialog person-edit-dialog"
        onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
        <header>
            <h2 id="edit-profile-title">Edit profile</h2>
            <button type="button" aria-label="Close edit profile" disabled={busy} onClick={onClose}><X size={18}/></button>
        </header>

        <div className="person-edit-avatar">
            <Avatar name={profile?.username || "Your profile"} src={avatarPreview || profile?.profilePicture} size={76}/>
            <div className="person-edit-avatar-controls">
                <label className="person-upload-btn">
                    <Camera size={16} aria-hidden="true"/>
                    <span>{avatarFile ? "Choose another photo" : "Change photo"}</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        onChange={handleAvatarSelect} disabled={busy} aria-label="Choose profile picture"/>
                </label>
                {avatarFile && <div className="person-actions">
                    <button type="button" className="person-primary" onClick={handleAvatarUpload} disabled={busy}>
                        {uploadingAvatar ? "Uploading…" : "Upload"}
                    </button>
                    <button type="button" onClick={() => { setAvatarFile(null); setAvatarPreview(""); setError(""); }} disabled={busy}>
                        Cancel
                    </button>
                </div>}
            </div>
        </div>

        <form className="person-edit-form" onSubmit={handleSave}>
            <div className="person-field">
                <label htmlFor={nameId}>Username</label>
                <input id={nameId} type="text" value={username} minLength={3} maxLength={20}
                    autoComplete="username" disabled={busy}
                    onChange={event => { setUsername(event.target.value); setNotice(""); }}/>
            </div>
            <div className="person-field">
                <label htmlFor={bioId}>Bio</label>
                <textarea id={bioId} rows={3} maxLength={120} value={bio} disabled={busy}
                    placeholder="Tell people a little about yourself…"
                    onChange={event => { setBio(event.target.value.slice(0, 120)); setNotice(""); }}/>
                <small>{bio.length}/120</small>
            </div>
            <div className="person-actions">
                <button type="button" disabled={busy} onClick={onClose}>Close</button>
                <button type="submit" className="person-primary" disabled={busy || unchanged}>
                    {saving ? "Saving…" : "Save changes"}
                </button>
            </div>
        </form>

        <section className="person-edit-intro" aria-label="Social intro">
            <button type="button" aria-expanded={introOpen} onClick={() => setIntroOpen(open => !open)}>
                {introOpen ? "Hide social intro" : "Edit social intro"}
            </button>
            {introOpen && <IntroEditor/>}
        </section>

        {(profile?.email || memberSince) && <dl className="person-account-meta">
            {profile?.email && <div><dt>Email</dt><dd>{profile.email}</dd></div>}
            {memberSince && <div><dt>Member since</dt><dd>{memberSince}</dd></div>}
        </dl>}

        {error && <p role="alert">{error}</p>}
        {notice && <p className="person-notice" role="status">{notice}</p>}
    </dialog>;
}

import { android } from "../../android/bridge";
import AndroidAlerts from "../../android/AndroidAlerts";
import { useMobileBack } from "../../hooks/useMobileBack";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ArrowLeft, Bell, ChevronRight, Flag, Laptop, LifeBuoy, Lock,
    MoonIcon, Palette, ShieldCheck, SunDimIcon, User, VolumeX
} from "lucide-react";
import { cache, refresh as refreshCache } from "../../cache/client";
import { myProfile, saveProfile } from "../../cache/profile";
import { authFetch } from "../../auth/webSession";
import { NOTIFICATION_SOUND_OPTIONS, playNotificationSound } from "../../utils/notificationSounds";
import AlertSettings from "./AlertSettings";
import ChangePasswordModal from "./ChangePasswordModal";
import DeleteAccountModal from "./DeleteAccountModal";
import DeviceSessions from "./DeviceSessions";
import BlockedAccounts from "../safety/BlockedAccounts";
import Avatar from "../globalcomp/Avatar";
import "../../styles/settings-view.css";

const DEFAULT_SETTINGS = {
    theme: "light",
    notificationSound: true,
    notificationSoundType: "default",
    showOnlineStatus: true,
    showLastSeen: true
};

const SECTIONS = [
    { id: "account", label: "Account", hint: "Email, password, Google, delete", Icon: User },
    { id: "privacy", label: "Privacy", hint: "Online status, last seen, blocked", Icon: Lock },
    { id: "notifications", label: "Notifications", hint: "Sounds, quiet hours, mutes", Icon: Bell },
    { id: "appearance", label: "Appearance", hint: "Light or dark theme", Icon: Palette },
    { id: "devices", label: "Devices", hint: "Signed-in sessions", Icon: Laptop },
    { id: "support", label: "Support", hint: "My reports & safety", Icon: LifeBuoy }
];

function applyTheme(theme) {
    document.body.setAttribute("data-chatnova-theme", theme);
    localStorage.setItem("chatnova_theme", theme);
    window.dispatchEvent(new CustomEvent("chatnova:theme-changed", { detail: { theme } }));
}

function MutedAccounts() {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState("");
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await authFetch(`${import.meta.env.VITE_API_URL || ""}/api/v1/notification-mutes`, { cache: "no-store" });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || "Could not load muted accounts.");
            setItems(data.muted || []);
        } catch (err) {
            setError(err.message || "Could not load muted accounts.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    async function unmute(userId) {
        setBusyId(userId);
        setError("");
        try {
            const res = await authFetch(`${import.meta.env.VITE_API_URL || ""}/api/v1/notification-mutes/${userId}`, { method: "DELETE" });
            if (!res.ok) throw new Error("Could not unmute this account.");
            setItems(prev => prev.filter(item => item.userId !== userId));
            refreshCache("activity");
        } catch (err) {
            setError(err.message || "Could not unmute this account.");
        } finally {
            setBusyId("");
        }
    }

    return <section className="settings-card" aria-label="Muted accounts">
        <div className="settings-card-head">
            <div>
                <strong>Muted accounts</strong>
                <span>Muted people won’t trigger alert sounds or appear in Activity.</span>
            </div>
        </div>
        {loading ? <p className="settings-muted" role="status">Loading muted accounts…</p> :
            error ? <p className="settings-error" role="alert">{error}</p> :
            items.length === 0 ? <p className="settings-muted"><VolumeX size={15} aria-hidden="true" /> No muted accounts.</p> :
            <ul className="settings-muted-list">
                {items.map(person => <li key={person.userId}>
                    <div className="settings-muted-person">
                        <Avatar name={person.username} src={person.profilePicture} size={34} />
                        <strong>{person.username}</strong>
                    </div>
                    <button type="button" disabled={busyId === person.userId} onClick={() => unmute(person.userId)}>
                        {busyId === person.userId ? "Unmuting…" : "Unmute"}
                    </button>
                </li>)}
            </ul>}
    </section>;
}

export default function SettingsView({ onBack, onOpen, canReview }) {
    const [section, setSection] = useState("account");
    const [mobileDetail, setMobileDetail] = useState(false);
    useMobileBack(mobileDetail, () => setMobileDetail(false));
    const [settings, setSettings] = useState(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);
    const [savingKey, setSavingKey] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [account, setAccount] = useState(null);
    const [linkStatus, setLinkStatus] = useState("idle");
    const [showPasswordModal, setShowPasswordModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const back = useRef(null);
    const googleOnly = account?.hasPassword === false;

    useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

    useEffect(() => {
        let active = true;
        const loadSettings = async () => {
            try {
                const data = { user: await cache.fetchQuery(myProfile) };
                const next = { ...DEFAULT_SETTINGS, ...(data.user?.preferences || {}) };
                if (!active) return;
                setAccount({ id: data.user.id, email: data.user.email, hasPassword: data.user.hasPassword });
                setSettings(next);
                applyTheme(next.theme);
                localStorage.setItem("chatnova_notification_sound", String(next.notificationSound));
                localStorage.setItem("chatnova_notification_sound_type", next.notificationSoundType || "default");
                localStorage.setItem("chatnova_show_online_status", String(next.showOnlineStatus));
                localStorage.setItem("chatnova_show_last_seen", String(next.showLastSeen));
            } catch (loadError) {
                if (active) {
                    const savedTheme = localStorage.getItem("chatnova_theme") || "light";
                    const savedSound = localStorage.getItem("chatnova_notification_sound") !== "false";
                    const savedOnline = localStorage.getItem("chatnova_show_online_status") !== "false";
                    const savedLastSeen = localStorage.getItem("chatnova_show_last_seen") !== "false";
                    const savedSoundType = localStorage.getItem("chatnova_notification_sound_type") || "default";
                    setSettings({ ...DEFAULT_SETTINGS, theme: savedTheme, notificationSound: savedSound, notificationSoundType: savedSoundType, showOnlineStatus: savedOnline, showLastSeen: savedLastSeen });
                    applyTheme(savedTheme);
                    setError(loadError.message || "Could not load saved settings. Local preferences are shown.");
                }
            } finally {
                if (active) setLoading(false);
            }
        };
        loadSettings();
        return () => { active = false; };
    }, []);

    async function requestPasswordLink() {
        if (!account?.email) return;
        setError("");
        setNotice("");
        setLinkStatus("sending");
        try {
            const response = await fetch(`${import.meta.env.VITE_API_URL || ""}/api/auth/recovery/start`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: account.email })
            });
            if (!response.ok) throw new Error("Couldn’t request a password link. Please try again later.");
            setLinkStatus("sent");
        } catch (err) {
            setLinkStatus("idle");
            setError(err.message || "Couldn’t request a password link.");
        }
    }

    const updateSetting = async (key, value) => {
        setError("");
        setNotice("");
        setSavingKey(key);
        const previous = settings;
        const next = { ...settings, [key]: value };
        setSettings(next);
        try {
            const response = await authFetch(`${import.meta.env.VITE_API_URL || ""}/api/users/me/settings`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ [key]: value })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to save setting");
            if (account) saveProfile({ id: account.id, preferences: data.preferences || next });
            setSettings({ ...DEFAULT_SETTINGS, ...(data.preferences || next) });
            if (key === "theme") applyTheme(value);
            if (key === "notificationSound") localStorage.setItem("chatnova_notification_sound", String(value));
            if (key === "notificationSoundType") localStorage.setItem("chatnova_notification_sound_type", value);
            if (key === "showOnlineStatus") localStorage.setItem("chatnova_show_online_status", String(value));
            if (key === "showLastSeen") localStorage.setItem("chatnova_show_last_seen", String(value));
            setNotice("Setting saved.");
        } catch (saveError) {
            setSettings(previous);
            if (key === "theme") applyTheme(previous.theme);
            setError(saveError.message || "Unable to save setting");
        } finally {
            setSavingKey("");
        }
    };

    const currentSection = SECTIONS.find(item => item.id === section) || SECTIONS[0];

    function openSection(id) {
        setSection(id);
        setMobileDetail(true);
        setError("");
        setNotice("");
    }

    function handleTopBack() {
        if (mobileDetail) setMobileDetail(false);
        else onBack?.();
    }

    return <main className={`settings-view ${mobileDetail ? "is-detail" : "is-list"}`} aria-label="Settings">
        <header className="settings-bar">
            <button type="button" ref={back} aria-label={mobileDetail ? "Back to settings list" : "Back from settings"}
                onClick={handleTopBack}><ArrowLeft size={20} /></button>
            <strong>{mobileDetail ? currentSection.label : "Settings"}</strong>
        </header>

        <div className="settings-shell">
            <nav className="settings-nav" aria-label="Settings sections">
                {SECTIONS.map(({ id, label, hint, Icon }) => (
                    <button key={id} type="button" className={section === id ? "is-active" : ""}
                        aria-current={section === id ? "page" : undefined}
                        onClick={() => openSection(id)}>
                        <span className="settings-nav-icon" aria-hidden="true"><Icon size={18} /></span>
                        <span className="settings-nav-copy">
                            <strong>{label}</strong>
                            <small>{hint}</small>
                        </span>
                        <ChevronRight size={16} className="settings-nav-chevron" aria-hidden="true" />
                    </button>
                ))}
            </nav>

            <section className="settings-detail" aria-label={currentSection.label}>
                <div className="settings-detail-head">
                    <h2>{currentSection.label}</h2>
                    <p>{currentSection.hint}</p>
                </div>

                {loading ? <p className="settings-muted" role="status">Loading settings…</p> : <>
                    {section === "account" && <div className="settings-stack">
                        <div className="settings-card">
                            <div className="settings-row">
                                <div><strong>Email</strong><span>{account?.email || "Not available"}</span></div>
                            </div>
                            <div className="settings-row">
                                <div>
                                    <strong>Sign-in method</strong>
                                    <span>{googleOnly ? "Google sign-in (no password set)" : "Email & password"}</span>
                                </div>
                            </div>
                        </div>

                        <div className="settings-card">
                            <div className="settings-row">
                                <div>
                                    <strong>{googleOnly ? "Set a password" : "Change password"}</strong>
                                    <span>{googleOnly
                                        ? (linkStatus === "sent"
                                            ? "Check your inbox and spam folder. The link expires in 15 minutes."
                                            : "Use a link sent to your verified email. Setting a password signs you out on all devices.")
                                        : "Update the password you use to sign in."}</span>
                                </div>
                                {googleOnly ? (
                                    <button type="button" onClick={requestPasswordLink}
                                        disabled={linkStatus !== "idle" || Boolean(savingKey)}>
                                        {linkStatus === "sending" ? "Requesting…" : linkStatus === "sent" ? "Link requested" : "Email me a link"}
                                    </button>
                                ) : (
                                    <button type="button" onClick={() => setShowPasswordModal(true)}
                                        disabled={!account || Boolean(savingKey)}>Change password</button>
                                )}
                            </div>
                        </div>

                        <div className="settings-card settings-danger-card">
                            <div className="settings-row">
                                <div>
                                    <strong>Delete account</strong>
                                    <span>Permanently remove your account, messages, posts and connections.</span>
                                </div>
                                <button type="button" className="settings-danger-btn" onClick={() => setShowDeleteModal(true)}
                                    disabled={!account || Boolean(savingKey)}>Delete account</button>
                            </div>
                        </div>
                    </div>}

                    {section === "privacy" && <div className="settings-stack">
                        <div className="settings-card">
                            <div className="settings-row">
                                <div>
                                    <strong>Show online status</strong>
                                    <span>When off, other users won’t see you in their online list.</span>
                                </div>
                                <button type="button" role="switch" aria-checked={settings.showOnlineStatus}
                                    aria-label="Show online status"
                                    className={`settings-switch ${settings.showOnlineStatus ? "is-on" : ""}`}
                                    disabled={Boolean(savingKey)}
                                    onClick={() => updateSetting("showOnlineStatus", !settings.showOnlineStatus)}><span /></button>
                            </div>
                            <div className="settings-row">
                                <div>
                                    <strong>Show last seen</strong>
                                    <span>When off, connections won’t see when you were last active.</span>
                                </div>
                                <button type="button" role="switch" aria-checked={settings.showLastSeen}
                                    aria-label="Show last seen"
                                    className={`settings-switch ${settings.showLastSeen ? "is-on" : ""}`}
                                    disabled={Boolean(savingKey)}
                                    onClick={() => updateSetting("showLastSeen", !settings.showLastSeen)}><span /></button>
                            </div>
                        </div>

                        <div className="settings-card">
                            <BlockedAccounts />
                        </div>
                    </div>}

                    {section === "notifications" && <div className="settings-stack">
                        {android && <AndroidAlerts />}
                        <div className="settings-card">
                            <div className="settings-row">
                                <div>
                                    <strong>Notification sound</strong>
                                    <span>Allow sounds for direct messages and connection requests.</span>
                                </div>
                                <button type="button" role="switch" aria-checked={settings.notificationSound}
                                    aria-label="Notification sound"
                                    className={`settings-switch ${settings.notificationSound ? "is-on" : ""}`}
                                    disabled={Boolean(savingKey)}
                                    onClick={() => updateSetting("notificationSound", !settings.notificationSound)}><span /></button>
                            </div>

                            <div className="settings-row settings-tone-row">
                                <div>
                                    <strong>Notification tone</strong>
                                    <span>Choose a sound and preview it before saving.</span>
                                </div>
                                <div className="settings-sound-controls">
                                    <select aria-label="Notification tone"
                                        value={settings.notificationSoundType || "default"}
                                        disabled={Boolean(savingKey)}
                                        onChange={event => updateSetting("notificationSoundType", event.target.value)}>
                                        {NOTIFICATION_SOUND_OPTIONS.map(option => (
                                            <option key={option.value} value={option.value}>{option.label}</option>
                                        ))}
                                    </select>
                                    <button type="button" onClick={() => playNotificationSound(settings.notificationSoundType)}
                                        aria-label="Preview selected notification tone">▶ Preview</button>
                                </div>
                            </div>
                        </div>

                        <div className="settings-card settings-alerts-card">
                            <AlertSettings settings={settings} saving={Boolean(savingKey)} update={updateSetting} />
                        </div>

                        <MutedAccounts />
                    </div>}

                    {section === "appearance" && <div className="settings-stack">
                        <div className="settings-card">
                            <div className="settings-row">
                                <div>
                                    <strong>Theme</strong>
                                    <span>Switch between light and dark mode.</span>
                                </div>
                                <div className="settings-theme-group" role="group" aria-label="Theme choice">
                                    <button type="button" className={settings.theme === "light" ? "settings-primary-btn" : ""}
                                        aria-pressed={settings.theme === "light"} disabled={Boolean(savingKey)}
                                        onClick={() => updateSetting("theme", "light")}>
                                        <SunDimIcon size={17} aria-hidden="true" /> Light
                                    </button>
                                    <button type="button" className={settings.theme === "dark" ? "settings-primary-btn" : ""}
                                        aria-pressed={settings.theme === "dark"} disabled={Boolean(savingKey)}
                                        onClick={() => updateSetting("theme", "dark")}>
                                        <MoonIcon size={17} aria-hidden="true" /> Dark
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>}

                    {section === "devices" && <div className="settings-stack">
                        <div className="settings-card">
                            <DeviceSessions inline />
                        </div>
                    </div>}

                    {section === "support" && <div className="settings-stack">
                        <div className="settings-card">
                            <div className="settings-row">
                                <div>
                                    <strong>My reports</strong>
                                    <span>Check the status of content reports you submitted in the past seven days.</span>
                                </div>
                                <button type="button" onClick={e => onOpen?.("reports", e.currentTarget)}>
                                    <Flag size={16} aria-hidden="true" /> Open My reports
                                </button>
                            </div>
                            {canReview && <div className="settings-row">
                                <div>
                                    <strong>Report review</strong>
                                    <span>Staff moderation queue (requires authenticator code).</span>
                                </div>
                                <button type="button" className="settings-primary-btn" onClick={e => onOpen?.("review", e.currentTarget)}>
                                    <ShieldCheck size={16} aria-hidden="true" /> Open Report review
                                </button>
                            </div>}
                        </div>
                    </div>}
                </>}

                {savingKey && <p className="settings-muted" role="status">Saving…</p>}
                {error && <p className="settings-error" role="alert">{error}</p>}
                {notice && !error && <p className="settings-notice" role="status">{notice}</p>}
            </section>
        </div>

        {showPasswordModal && <ChangePasswordModal onClose={() => setShowPasswordModal(false)} />}
        {showDeleteModal && <DeleteAccountModal googleOnly={googleOnly} onClose={() => setShowDeleteModal(false)} />}
    </main>;
}

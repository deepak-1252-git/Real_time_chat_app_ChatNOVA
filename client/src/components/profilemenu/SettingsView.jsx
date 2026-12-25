import { useWallpaper } from "../../hooks/useWallpaper";
import WallpaperPicker from "../chat/WallpaperPicker";
import { savedTheme, applyTheme } from "../../theme";
import { android } from "../../android/bridge";
import AndroidAlerts from "../../android/AndroidAlerts";
import MyReports from "../safety/MyReports";
import Review from "../../pages/Review";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ArrowLeft, Bell, ChevronRight, Flag, Laptop, LifeBuoy, Lock,
    LogOut, MoonIcon, Palette, ShieldCheck, SunDimIcon, User, VolumeX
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
    theme: "system",
    notificationSound: true,
    notificationVolume: "medium",
    notificationSoundType: "default",
    showOnlineStatus: true,
    showLastSeen: true
};

const SECTIONS = [
    { id: "account", label: "Account", hint: "Email, password and account deletion", Icon: User },
    { id: "privacy", label: "Privacy", hint: "Online status, last seen, blocked", Icon: Lock },
    { id: "notifications", label: "Notifications", hint: "Sounds, quiet hours, mutes", Icon: Bell },
    { id: "appearance", label: "Appearance", hint: "Theme and chat wallpaper", Icon: Palette },
    { id: "devices", label: "Devices", hint: "Signed-in sessions", Icon: Laptop },
    { id: "support", label: "Support", hint: "My reports & safety", Icon: LifeBuoy }
];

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

const volumes = ["low", "medium", "high"];

function Support({ canReview, initial }) {
    const [opened, setOpened] = useState(initial);
    function toggle(next) { setOpened(old => old === next ? "" : next); }
    return <div className="support-panels">
        <button type="button" className="support-toggle" aria-expanded={opened === "reports"} onClick={() => toggle("reports")}>
            <Flag size={18}/> My reports <ChevronRight size={16}/>
        </button>
        {opened === "reports" && <MyReports inline/>}
        {canReview && <>
            <button type="button" className="support-toggle" aria-expanded={opened === "review"} onClick={() => toggle("review")}>
                <ShieldCheck size={18}/> Report view <ChevronRight size={16}/>
            </button>
            {opened === "review" && <Review embedded inline/>}
        </>}
    </div>;
}

export default function SettingsView({ owner, onBack, onOpen, canReview, initial }) {
    const wallpaper = useWallpaper(owner);
    const [section, setSection] = useState(initial ? "support" : "");
    const [settings, setSettings] = useState(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);
    const [savingKey, setSavingKey] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [account, setAccount] = useState(null);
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
                    const localTheme = savedTheme();
                    const savedSound = localStorage.getItem("chatnova_notification_sound") !== "false";
                    const savedOnline = localStorage.getItem("chatnova_show_online_status") !== "false";
                    const savedLastSeen = localStorage.getItem("chatnova_show_last_seen") !== "false";
                    const savedSoundType = localStorage.getItem("chatnova_notification_sound_type") || "default";
                    setSettings({ ...DEFAULT_SETTINGS, theme: localTheme, notificationSound: savedSound, notificationSoundType: savedSoundType, showOnlineStatus: savedOnline, showLastSeen: savedLastSeen });
                    applyTheme(localTheme);
                    setError(loadError.message || "Could not load saved settings. Local preferences are shown.");
                }
            } finally {
                if (active) setLoading(false);
            }
        };
        loadSettings();
        return () => { active = false; };
    }, []);

    const updateSetting = async (key, value) => {
        setError("");
        setNotice("");
        setSavingKey(key);
        const previous = settings;
        const next = { ...settings, [key]: value };
        setSettings(next);
        if (key === "theme") applyTheme(value);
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

    function openSection(id, button) {
        setSection(id === section ? "" : id);
        setError("");
        setNotice("");
        requestAnimationFrame(() => button.scrollIntoView({ block: "nearest" }));
    }

    return <main className="settings-view" aria-label="Settings">
        <header className="settings-bar">
            <button type="button" ref={back} aria-label="Back from settings" onClick={onBack}><ArrowLeft size={20}/></button>
            <strong>Settings</strong>
        </header>
        <div className="settings-shell">
            <div className="settings-nav">
                {SECTIONS.map(({ id, label, hint, Icon }) => <section key={id} className="settings-section">
                    <button type="button" className={"section-toggle" + (section === id ? " is-active" : "")}
                        aria-expanded={section === id} aria-controls={"settings-" + id}
                        onClick={event => openSection(id, event.currentTarget)}>
                        <span className="settings-nav-icon" aria-hidden="true"><Icon size={18}/></span>
                        <span className="settings-nav-copy"><strong>{label}</strong><small>{hint}</small></span>
                        <ChevronRight size={16} className="settings-nav-chevron" aria-hidden="true"/>
                    </button>
                    <div id={"settings-" + id} className="settings-detail" hidden={section !== id}>
                        {section === id && <>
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
                                                    ? "Verify your email to set a password. This signs you out on all devices."
                                                    : "Verify your email and current password to choose a new password."}</span>
                                            </div>
                                            <button type="button" onClick={() => setShowPasswordModal(true)}
                                                disabled={!account?.email || Boolean(savingKey)}>
                                                {googleOnly ? "Set password" : "Change password"}
                                            </button>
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
                                                <button type="button" onClick={() => playNotificationSound(settings.notificationSoundType, settings.notificationVolume)}
                                                    aria-label="Preview selected notification tone">▶ Preview</button>
                                            </div>
                                        </div>
                                        <label className="settings-volume">
                                            <strong>Volume</strong>
                                            <input type="range" min="0" max="2" step="1" aria-label="Notification volume"
                                                aria-valuetext={settings.notificationVolume} disabled={Boolean(savingKey)}
                                                value={volumes.indexOf(settings.notificationVolume)}
                                                onChange={e => updateSetting("notificationVolume", volumes[Number(e.target.value)])}/>
                                            <span>{settings.notificationVolume}</span>
                                        </label>
                                    </div>

                                    <div className="settings-card settings-alerts-card">
                                        <AlertSettings settings={settings} saving={Boolean(savingKey)} update={updateSetting} />
                                    </div>

                                    <MutedAccounts />
                                </div>}

                                {section === "appearance" && <div className="settings-stack">
                                    <div className="settings-card">
                                        <div className="theme-heading">
                                            <strong>Theme</strong>
                                            <span>System follows your device’s appearance.</span>
                                        </div>
                                        <div className="settings-theme-group" role="group" aria-label="Theme choice">
                                            {[
                                                ["light", "Light", SunDimIcon],
                                                ["dark", "Dark", MoonIcon],
                                                ["system", "System", Laptop]
                                            ].map(([value, label, Icon]) => (
                                                <button key={value} type="button" aria-pressed={settings.theme === value}
                                                    disabled={loading || Boolean(savingKey)}
                                                    onClick={() => settings.theme !== value && updateSetting("theme", value)}>
                                                    <Icon size={19} aria-hidden="true" /> {label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="settings-card">
                                        <WallpaperPicker preference={wallpaper}/>
                                    </div>
                                </div>}

                                {section === "devices" && <div className="settings-stack">
                                    <div className="settings-card">
                                        <DeviceSessions inline />
                                    </div>
                                </div>}

                                {section === "support" && <Support canReview={canReview} initial={initial}/>}
                            </>}

                            {savingKey && <p className="settings-muted" role="status">Saving…</p>}
                            {error && <p className="settings-error" role="alert">{error}</p>}
                            {notice && !error && <p className="settings-notice" role="status">{notice}</p>}
                        </>}
                    </div>
                </section>)}
                <button type="button" className="settings-signout" onClick={e => onOpen("logout", e.currentTarget)}>
                    <LogOut size={18}/> Sign out
                </button>
            </div>
        </div>

        {showPasswordModal && account && <ChangePasswordModal account={account} onClose={() => setShowPasswordModal(false)} />}
        {showDeleteModal && <DeleteAccountModal googleOnly={googleOnly} onClose={() => setShowDeleteModal(false)} />}
    </main>;
}

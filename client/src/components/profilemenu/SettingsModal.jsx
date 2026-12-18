import { cache } from "../../cache/client";
import { myProfile, saveProfile } from "../../cache/profile";
import AlertSettings from "./AlertSettings";
import MyReports from "../safety/MyReports";
import BlockedAccounts from "../safety/BlockedAccounts";
import { authFetch } from "../../auth/webSession";
import { useEffect, useRef, useState } from "react";
import { MoonIcon, SunDimIcon } from 'lucide-react';
import { NOTIFICATION_SOUND_OPTIONS, playNotificationSound } from "../../utils/notificationSounds";
import ChangePasswordModal from './ChangePasswordModal';
import DeviceSessions from "./DeviceSessions";
import DeleteAccountModal from "./DeleteAccountModal";

const DEFAULT_SETTINGS = {
    theme: "light",
    notificationSound: true,
    notificationSoundType: "default",
    showOnlineStatus: true,
    showLastSeen: true
};

function applyTheme(theme) {
    document.body.setAttribute("data-chatnova-theme", theme);
    localStorage.setItem("chatnova_theme", theme);
    window.dispatchEvent(new CustomEvent("chatnova:theme-changed", { detail: { theme } }));
}

function SettingsModal({ onClose, onOpen, canReview }) {
    const [settings, setSettings] = useState(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);
    const [savingKey, setSavingKey] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [account, setAccount] = useState(null);
    const [linkStatus, setLinkStatus] = useState("idle");
    const googleOnly = account?.hasPassword === false;
    const [showPasswordModal, setShowPasswordModal] = useState(false);
    const reportsButton = useRef(null);
    const [showReports, setShowReports] = useState(false);
    const devicesButton = useRef(null);
    const [showDevices, setShowDevices] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);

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

    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.key === "Escape" && !savingKey && !showDevices && !showReports && !showDeleteModal && !showPasswordModal) onClose();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose, savingKey, showDevices, showReports, showDeleteModal, showPasswordModal]);

    async function requestPasswordLink() {
        setError("");
        setNotice("");
        setLinkStatus("sending");
        try {
            const response = await fetch(`${import.meta.env.VITE_API_URL}/api/auth/recovery/start`, {
                method: "POST", headers: { "Content-Type": "application/json" },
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

            const response = await authFetch(`${import.meta.env.VITE_API_URL}/api/users/me/settings`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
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

    return (
        <div className="profile-modal-backdrop settings-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingKey) onClose(); }}>
            <section className="profile-modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title">
                <div className="profile-modal-heading">
                    <h2 id="settings-modal-title">Settings</h2>
                    <button type="button" className="profile-modal-close" onClick={onClose} aria-label="Close settings" disabled={Boolean(savingKey)}>×</button>
                </div>

                {loading ? <p className="profile-modal-message">Loading settings...</p> : (
                    <div className="settings-options">
                        <div className="profile-shortcuts"><button onClick={e => onOpen("activity", e.currentTarget)}>Activity</button>
                            {canReview && <button onClick={e => onOpen("review", e.currentTarget)}>Report review</button>}
                        </div>
                        <BlockedAccounts />
                        <div className="settings-option">
                            <div><strong>Content reports</strong><span>Check the status of reports you submitted.</span></div>
                            <button type="button" ref={reportsButton} className="settings-password-open" aria-haspopup="dialog"
                                disabled={Boolean(savingKey)} onClick={() => setShowReports(true)}>My reports</button>
                        </div>
                        <div className="settings-option">
                            <div><strong>Appearance</strong><span>Choose light or dark mode.</span></div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={settings.theme === "dark"}
                                aria-label="Toggle dark mode"
                                className={`settings-switch ${settings.theme === "dark" ? "is-on" : ""}`}
                                disabled={Boolean(savingKey)}
                                onClick={() =>
                                    updateSetting(
                                        "theme",
                                        settings.theme === "light" ? "dark" : "light"
                                    )
                                }
                            >
                                <span>
                                    {settings.theme === "light" ? <SunDimIcon /> : <MoonIcon />}
                                </span>

                            </button>
                        </div>

                        <div className="settings-option">
                            <div><strong>Notification sound</strong><span>Allow sounds for direct messages and connection requests.</span></div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={settings.notificationSound}
                                aria-label="Notification sound"
                                className={`settings-switch ${settings.notificationSound ? "is-on" : ""}`}
                                disabled={Boolean(savingKey)}
                                onClick={() => updateSetting("notificationSound", !settings.notificationSound)}
                            ><span /></button>
                        </div>

                        <AlertSettings settings={settings} saving={Boolean(savingKey)} update={updateSetting} />

                        <div className="settings-option settings-sound-option">
                            <div><strong>Notification tone</strong><span>Choose a sound and preview it before saving.</span></div>
                            <div className="settings-sound-controls">
                                <select
                                    aria-label="Notification tone"
                                    value={settings.notificationSoundType || "default"}
                                    disabled={Boolean(savingKey)}
                                    onChange={(event) => updateSetting("notificationSoundType", event.target.value)}
                                >
                                    {NOTIFICATION_SOUND_OPTIONS.map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    className="settings-preview-button"
                                    onClick={() => playNotificationSound(settings.notificationSoundType)}
                                    aria-label="Preview selected notification tone"
                                >
                                    ▶ Preview
                                </button>
                            </div>
                        </div>

                        <div className="settings-option">
                            <div><strong>Show online status</strong><span>When off, other users won't see you in their online users list.</span></div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={settings.showOnlineStatus}
                                aria-label="Show online status"
                                className={`settings-switch ${settings.showOnlineStatus ? "is-on" : ""}`}
                                disabled={Boolean(savingKey)}
                                onClick={() => updateSetting("showOnlineStatus", !settings.showOnlineStatus)}
                            ><span /></button>
                        </div>

                        <div className="settings-option">
                            <div><strong>Show last seen</strong><span>When off, connections won't see when you were last active.</span></div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={settings.showLastSeen}
                                aria-label="Show last seen"
                                className={`settings-switch ${settings.showLastSeen ? "is-on" : ""}`}
                                disabled={Boolean(savingKey)}
                                onClick={() => updateSetting("showLastSeen", !settings.showLastSeen)}
                            ><span /></button>
                        </div>

                        <section className="settings-security-section" aria-labelledby="settings-security-title">
                            <div className="settings-password-heading">
                                <strong id="settings-security-title">Security</strong>
                                <span>Manage your account password and sign-in security.</span>
                            </div>
                            <div className="settings-password-card">
                                <div className="settings-password-card-copy"><strong>Signed-in devices</strong></div>
                                <button type="button" className="settings-password-open" ref={devicesButton} onClick={() => setShowDevices(true)}
                                    disabled={Boolean(savingKey)}>Manage devices</button>
                            </div>
                            <div className="settings-password-card">
                                <div className="settings-password-card-copy">
                                    <strong>{googleOnly ? "Set a password" : "Change password"}</strong>
                                    {googleOnly && <span role="status">{linkStatus === "sent"
                                        ? "Check your inbox and spam folder. The link expires in 15 minutes."
                                        : "Use a link sent to your verified email. Setting a password signs you out on all devices."}</span>}
                                </div>
                                {googleOnly ? (
                                    <button type="button" className="settings-password-open" onClick={requestPasswordLink}
                                        disabled={linkStatus !== "idle" || Boolean(savingKey)}>
                                        {linkStatus === "sending" ? "Requesting…" : linkStatus === "sent" ? "Link requested" : "Email me a link"}
                                    </button>
                                ) : (
                                    <button type="button" className="settings-password-open" onClick={() => setShowPasswordModal(true)}
                                        disabled={!account || Boolean(savingKey)}>Change password</button>
                                )}
                            </div>
                            <div className="settings-password-card">
                                <div className="settings-password-card-copy">
                                    <strong>Delete account</strong>
                                </div>
                                <button type="button" className="settings-delete-open" onClick={() => setShowDeleteModal(true)} disabled={!account || Boolean(savingKey)}>Delete account</button>
                            </div>
                        </section>
                    </div>
                )}
                {savingKey && <p className="settings-saving">Saving...</p>}
                {error && <p className="profile-modal-error" role="alert">{error}</p>}
                {notice && !error && <p className="settings-success" role="status">{notice}</p>}
            </section>
            {showReports && <MyReports onClose={() => {
                setShowReports(false);
                requestAnimationFrame(() => reportsButton.current?.focus());
            }} />}
            {showDevices && <DeviceSessions onClose={() => {
                setShowDevices(false);
                requestAnimationFrame(() => devicesButton.current?.focus());
            }} />}
            {showPasswordModal && <ChangePasswordModal onClose={() => setShowPasswordModal(false)} />}
            {showDeleteModal && <DeleteAccountModal googleOnly={googleOnly} onClose={() => setShowDeleteModal(false)} />}
        </div>
    );
}

export default SettingsModal;
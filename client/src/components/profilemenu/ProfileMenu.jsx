import { signOut } from "../../auth/webSession";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOutIcon, SettingsIcon, ShieldCheck, UserCircle } from "lucide-react";
import ProfileModal from "./ProfileModal";
import SettingsModal from "./SettingsModal";
import Avatar from "../globalcomp/Avatar";
import socket from "../../socket";

function ProfileMenu({ user }) {
    const [profileOpen, setProfileOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [currentUser, setCurrentUser] = useState(user);
 
    useEffect(() => { setCurrentUser(user); }, [user]);
    const [logoutError, setLogoutError] = useState("");
    const [loggingOut, setLoggingOut] = useState(false);
    const navigate = useNavigate();

    const handleLogout = async () => {
        setLoggingOut(true);
        setLogoutError("");
        try {
            await signOut();
            socket.disconnect();
            navigate("/login", { replace: true });
        } catch {
            setLogoutError("Sign-out failed. Check your connection and try again.");
            setLoggingOut(false);
        }
    };

    const openProfile = () => {
        setProfileOpen(true);
    };

    const openSettings = () => {
        setSettingsOpen(true);
    };

    return (
        <>
            <div className="profile-menu">
                <div className="profile-info">
                    <Avatar
                        src={currentUser?.profilePicture}
                        name={currentUser?.username || "My Account"}
                        className="profile-avatar"
                        size={42}
                    />
                    <h2>{currentUser?.username || "My Account"}</h2>
                </div>

                {logoutError && <p role="alert">{logoutError}</p>}
                <div className={user?.canReviewMessages ? "profile-dropdown with-review" : "profile-dropdown"}>
                    <button type="button" role="menuitem" className="menu-button" aria-label="My profile" onClick={openProfile}><UserCircle /> </button>
                    <button type="button" role="menuitem" className="menu-button" aria-label="Settings" onClick={openSettings}><SettingsIcon /> </button>
                    {user?.canReviewMessages && <button type="button" role="menuitem" className="menu-button"
                        aria-label="Message review" title="Message review" onClick={() => navigate("/review")}><ShieldCheck /></button>}
                    <button type="button" role="menuitem" className="logout-button" aria-label="Sign out" disabled={loggingOut} onClick={handleLogout}><LogOutIcon /></button>
                </div>

            </div>

            {profileOpen && <ProfileModal user={currentUser} onProfileUpdated={setCurrentUser} onClose={() => setProfileOpen(false)} />}
            {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
        </>
    );
}

export default ProfileMenu;

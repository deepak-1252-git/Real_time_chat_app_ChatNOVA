import { chatLifetime } from "../../cache/chatRetention.js";
import WallpaperPicker from "./WallpaperPicker";
import { useDialogBack } from "../../hooks/useMobileBack";
import { useQuery } from "@tanstack/react-query";
import { authFetch } from "../../auth/webSession";
import ProfileSafety from "../safety/ProfileSafety";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Phone, UserCircle, X } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import MuteAlerts from "../profilemenu/MuteAlerts";
import { ChatAttachment } from "./ChatPhoto";

export default function ContactDrawer({
    wallpaper,
    peer,
    name,
    picture,
    bio,
    online,
    onProfile,
    onCall,
    onRemove,
    onClose
}) {
    const dialog = useRef(null);
    useDialogBack(dialog);
    useEffect(() => {
        const el = dialog.current;
        const query = window.matchMedia("(max-width: 1023px)");
        const show = () => {
            el.close();
            if (query.matches) el.showModal();
            else el.show();
        };
        show();
        query.addEventListener("change", show);
        return () => {
            query.removeEventListener("change", show);
            el.close();
        };
    }, []);
    const [all, setAll] = useState(false);
    const [, update] = useState(0);
    const { data, isError, refetch } = useQuery({
        queryKey: ["shared", String(peer)], gcTime: 0,
        queryFn: async ({ signal }) => {
            const res = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/messages/" + peer +
                "/actions/shared", { signal, cache: "no-store" });
            if (!res.ok) throw new Error("Shared photos unavailable.");
            return (await res.json()).photos;
        }
    });
    const photos = (data || []).filter(photo => Date.parse(photo.createdAt) + chatLifetime > Date.now());
    const oldest = photos.at(-1)?.createdAt;
    useEffect(() => {
        if (!oldest) return;
        const timer = setTimeout(() => update(n => n + 1), Math.max(1, Date.parse(oldest) + chatLifetime + 1 - Date.now()));
        return () => clearTimeout(timer);
    }, [oldest]);
    return (
        <dialog
            className="contact-drawer"
            ref={dialog}
            aria-label="Contact info"
            onCancel={(e) => {
                e.preventDefault();
                onClose();
            }}
        >
            <header>
                <button onClick={onClose} aria-label="Back to chat">
                    <ArrowLeft size={21} />
                </button>
                <strong>Contact info</strong>
            </header>
            <section className="contact-card">
                <div className="contact-cover" />
                <Avatar name={name} src={picture} size={64} isOnline={online} />
                <h2>{name}</h2>
                {bio && <p>{bio}</p>}
                <div className="contact-tools">
                    <button aria-label="View full profile" title="View full profile" onClick={onProfile}>
                        <UserCircle size={17} /> Profile
                    </button>
                    <button
                        aria-label="Start voice call"
                        title="Voice call"
                        onClick={onCall}
                    >
                        <Phone size={17} /> Call
                    </button>
                </div>
            </section>
            <section>
                <h3>
                    <span>Shared media · {photos.length}</span>
                    {photos.length > 0 && <button type="button" aria-expanded={all}
                        onClick={() => setAll(value => !value)}>{all ? "Show less" : "See all"}</button>}
                </h3>
                {isError ? <button onClick={() => refetch()}>Retry shared media</button> : !data ?
                    <p role="status">Loading photos…</p> : photos.length ? (
                    <div className="shared-photos">
                        {(all ? photos : photos.slice(0, 3)).map((photo) => (
                            <ChatAttachment peer={peer} key={photo._id} id={photo._id} />
                        ))}
                    </div>
                ) : (
                    <p>No photos from the last 72 hours.</p>
                )}
            </section>
            <section>
                <h3>Conversation settings</h3>
                <WallpaperPicker preference={wallpaper}/>
                <MuteAlerts peer={peer}/>
                <ProfileSafety user={{ userId: peer, username: name }} onClose={onClose}/>
                <button className="disconnect-action" onClick={onRemove}>
                    <X size={15} /> Remove connection
                </button>
            </section>
        </dialog>
    );
}

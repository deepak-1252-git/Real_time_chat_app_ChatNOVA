import { useDialogBack } from "../../hooks/useMobileBack";
import { useEffect, useRef } from "react";
import { ArrowLeft, Phone, UserCircle, X } from "lucide-react";
import Avatar from "../globalcomp/Avatar";
import MuteAlerts from "../profilemenu/MuteAlerts";
import { ChatAttachment } from "./ChatPhoto";

export default function ContactDrawer({
    peer,
    name,
    picture,
    bio,
    online,
    messages,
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
    const photos = messages.filter((message) => message.photo);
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
                    <ArrowLeft size={16} /> Chat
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
                        <UserCircle size={17} />
                    </button>
                    <button
                        aria-label="Start voice call"
                        title="Voice call"
                        disabled={!online}
                        onClick={onCall}
                    >
                        <Phone size={17} />
                    </button>
                </div>
            </section>
            <section>
                <h3>
                    Shared media <span>{photos.length}</span>
                </h3>
                {photos.length ? (
                    <div className="shared-photos">
                        {photos.map((photo) => (
                            <ChatAttachment peer={peer} key={photo._id} id={photo._id} />
                        ))}
                    </div>
                ) : (
                    <p>No photos in the loaded messages.</p>
                )}
            </section>
            <section>
                <h3>Conversation settings</h3>
                <MuteAlerts peer={peer} />
                <button className="disconnect-action" onClick={onRemove}>
                    <X size={15} /> Remove connection
                </button>
            </section>
        </dialog>
    );
}

import { useEffect, useState } from "react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import SpeakerButton from "./SpeakerButton";
import Avatar from "../globalcomp/Avatar";

export default function ConnectedCallOverlay({
    caller,
    selectedUser,
    displayName,
    profilePicture,
    callType,
    isMuted,
    onMute,
    onEndCall
}) {
    const [started] = useState(() => Date.now());
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
        return () => clearInterval(timer);
    }, [started]);
    const duration = [Math.floor(seconds / 60), seconds % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
    const name = displayName || caller || selectedUser;
    return (
        <div className="call-test-overlay">
            <section className="call-test-box" role="dialog" aria-label="Connected call">
                <span className="call-kind">{callType === "audio" ? "Voice call" : "Video call"}</span>
                <Avatar src={profilePicture} name={name} className="call-avatar" size={88} />
                <h2>{name}</h2>
                <p>
                    <time>{duration}</time> · Connected
                </p>
                <div className="incoming-call-actions">
                    <SpeakerButton />
                    <button
                        className="mute-call-button"
                        aria-label={isMuted ? "Unmute" : "Mute"}
                        aria-pressed={isMuted}
                        onClick={onMute}
                    >
                        {isMuted ? <MicOff /> : <Mic />}
                    </button>
                    <button className="reject-call-button" aria-label="End call" onClick={onEndCall}>
                        <PhoneOff />
                    </button>
                </div>
            </section>
        </div>
    );
}

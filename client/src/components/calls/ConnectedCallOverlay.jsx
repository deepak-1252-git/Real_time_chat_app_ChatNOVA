import { useEffect, useState } from "react";
import { MessageCircle, Mic, MicOff, PhoneOff, RefreshCw } from "lucide-react";
import SpeakerButton from "./SpeakerButton";
import Avatar from "../globalcomp/Avatar";

export default function ConnectedCallOverlay({
    health, minimized, onChat,
    onRetry,
    caller,
    selectedUser,
    displayName,
    profilePicture,
    callType,
    isMuted,
    onMute,
    onEndCall
}) {
    const { started, status } = health;
    const [retry, setRetry] = useState("");
    async function refresh() {
        if (retry === "pending") return;
        setRetry("pending");
        try {
            await onRetry();
            setRetry("");
        } catch { setRetry("failed"); }
    }
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        if (!started) return;
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
        return () => clearInterval(timer);
    }, [started]);
    const duration = [Math.floor(seconds / 60), seconds % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
    const name = displayName || caller || selectedUser;
    return (
        <div className="call-test-overlay" style={minimized ? { display: "none" } : undefined}>
            <section className="call-test-box" role="dialog" aria-label="Connected call">
                <span className="call-kind">{callType === "audio" ? "Voice call" : "Video call"}</span>
                <Avatar src={profilePicture} name={name} className="call-avatar" size={88} />
                <h2>{name}</h2>
                <p>
                    {started && <><time>{duration}</time> · </>}{status}
                </p>
                {started && (health.mic !== null || health.remote !== null) &&
                    <div className="voice-signals" aria-label="Audio activity">
                        {health.mic !== null && <span data-active={!isMuted && health.mic}>{isMuted ? "Muted" : "Mic"}</span>}
                        {health.remote !== null && <span data-active={health.remote}>Incoming</span>}
                    </div>}
                <div className="incoming-call-actions">
                    <button type="button" className="call-speaker" aria-label="Chat during call" onClick={onChat}>
                        <MessageCircle size={21}/>
                    </button>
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
                {(started || status === "No incoming audio" || status === "No outgoing audio" || status === "Microphone unavailable") &&
                    <button type="button" className="refresh-call-audio" disabled={retry === "pending"}
                    onClick={refresh}><RefreshCw size={14} aria-hidden="true" />
                    {retry === "pending" ? "Retrying…" : "Retry audio"}</button>}
                {retry === "failed" && <p role="status">Check microphone access and try again.</p>}
            </section>
        </div>
    );
}

import { useEffect, useRef, useState } from "react";
import { callMedia, hasCallMedia } from "../../android/callMedia";
import { SwitchCamera, MessageCircle, Mic, MicOff, PhoneOff, PictureInPicture2, Video, VideoOff } from "lucide-react";
import SpeakerButton from "./SpeakerButton";
import Avatar from "../globalcomp/Avatar";
import useCallPlayback from "../../hooks/useCallPlayback";
import useVideoPip from "../../hooks/useVideoPip";

function useFloatingTile() {
    const gesture = useRef(null);
    const [swapped, setSwapped] = useState(false);
    const [position, setPosition] = useState({ x: "100%", y: "0%" });
    function start(event) {
        if (!event.isPrimary || event.button !== 0) return;
        const button = event.currentTarget;
        const area = button.parentElement.getBoundingClientRect();
        const tile = button.getBoundingClientRect();
        button.setPointerCapture(event.pointerId);
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
            left: tile.left - area.left, top: tile.top - area.top,
            width: Math.max(0, area.width - tile.width), height: Math.max(0, area.height - tile.height) };
    }
    function move(event) {
        const g = gesture.current;
        if (g?.id !== event.pointerId) return;
        const dx = event.clientX - g.x, dy = event.clientY - g.y;
        if (!g.moved && Math.hypot(dx, dy) < 7) return;
        g.moved = true;
        g.lastX = Math.max(0, Math.min(g.width, g.left + dx));
        g.lastY = Math.max(0, Math.min(g.height, g.top + dy));
        setPosition({ x: g.lastX + "px", y: g.lastY + "px", dragging: true });
    }
    function finish(event) {
        const g = gesture.current;
        if (g?.id !== event.pointerId) return;
        gesture.current = null;
        // Touch browsers can suppress a click immediately after a drag. Handle
        // the release directly and leave click for keyboard / assistive input.
        if (!g.moved && event.type === "pointerup" &&
            Math.hypot(event.clientX - g.x, event.clientY - g.y) < 7) {
            setSwapped(value => !value);
        }
        // Percentages keep the same corner on rotation and after leaving PiP.
        if (g.moved) setPosition({ x: g.lastX < g.width / 2 ? "0%" : "100%",
            y: g.lastY < g.height / 2 ? "0%" : "100%" });
    }
    function swap(event) {
        if (event.detail === 0) setSwapped(value => !value);
    }
    return { swapped, position, handlers: { onPointerDown: start, onPointerMove: move, onPointerUp: finish,
        onPointerCancel: finish, onLostPointerCapture: finish, onClick: swap } };
}

export default function VideoCall({ audioStatus, localStream, remoteStream, remoteUserName, picture, isMuted,
    isCameraOff, onMute, onCamera, onEndCall, onChat, onFlip, minimized }) {
    const [hidden, setHidden] = useState(false);
    const [revision, setRevision] = useState(0);
    const [flipping, setFlipping] = useState(false);
    const [lensError, setLensError] = useState(false);
    const [rear, setRear] = useState(() => localStream?.getVideoTracks()[0]?.getSettings().facingMode === "environment");
    const timer = useRef(null);
    function reveal() {
        clearTimeout(timer.current);
        setHidden(false);
        timer.current = setTimeout(() => setHidden(true), 3500);
    }
    useEffect(() => {
        if (!minimized) reveal();
        return () => clearTimeout(timer.current);
    }, [minimized]);
    useEffect(() => {
        if (!hasCallMedia) return;
        callMedia.navigation({ hidden: hidden && !minimized }).catch(() => {});
    }, [hidden, minimized]);
    useEffect(() => () => {
        if (hasCallMedia) callMedia.navigation({ hidden: false }).catch(() => {});
    }, []);
    async function flip() {
        if (flipping || isCameraOff) return;
        setFlipping(true);
        setLensError(false);
        try { setRear(await onFlip() === "environment"); }
        catch { setLensError(true); }
        finally {
            // addTrack on an existing local stream need not fire an addtrack event.
            setRevision(value => value + 1);
            setFlipping(false);
        }
    }
    const local = useCallPlayback(localStream, "video", revision);
    const remote = useCallPlayback(remoteStream, "video");
    const { swapped, position, handlers } = useFloatingTile();
    const pip = useVideoPip(onEndCall);
    const name = remoteUserName || "Video call";
    return <div className="video-call" role="dialog" aria-label={"Video call with " + name}
        data-minimized={minimized} data-hidden={hidden} data-rear={rear}
        onClick={event => {
            if (event.target.closest("button") || hidden) reveal();
            else { clearTimeout(timer.current); setHidden(true); }
        }}
        onFocus={reveal} onKeyDown={reveal}
        data-dragging={position.dragging} style={{ "--tile-x": position.x, "--tile-y": position.y }}>
        <div className="call-stage">
            <div className={"call-view call-peer " + (swapped ? "call-tile" : "call-main")}>
                <video ref={remote.player} className="remote-video" aria-label="Remote video"
                    muted autoPlay playsInline disablePictureInPicture data-ready={remote.ready}/>
                {!remote.ready && <div className="call-poster" role="status">
                    <Avatar src={picture} name={name} size={84}/>
                    <span>{remote.blocked ? "Video paused" : "Connecting…"}</span>
                </div>}
            </div>
            <div className={"call-view call-self " + (swapped ? "call-main" : "call-tile")}>
                <video ref={local.player} className="local-video" aria-label="Your video"
                    muted autoPlay playsInline disablePictureInPicture data-ready={local.ready && !isCameraOff}/>
                {isCameraOff && <VideoOff aria-label="Your camera is off"/>}
            </div>
            <button type="button" className="call-tile call-swap" {...handlers}
                aria-label="Swap video views" aria-pressed={swapped} title="Drag to move or tap to swap"/>
        </div>
        <div className="call-heading">
            <span className="remote-user-name">{name}{audioStatus && audioStatus !== "Connected" && <small className="video-audio-status">{audioStatus}</small>}</span>
            <button type="button" aria-label="Chat during call" onClick={onChat}><MessageCircle size={22}/></button>
            {pip.supported && <button type="button" aria-label="Minimize video call" onClick={pip.minimize}>
                <PictureInPicture2 size={22}/>
            </button>}
        </div>
        {lensError && <button className="call-pip-error" type="button" onClick={() => setLensError(false)}>
            Couldn’t switch cameras. Tap to dismiss.</button>}
        {pip.error && <p role="status" className="call-pip-error">Allow picture-in-picture in Android settings.</p>}
        {(remote.blocked || local.blocked) && <button className="call-play" type="button"
            onClick={() => { remote.retry(); local.retry(); }}>Tap to play video</button>}
        <div className="video-call-controls">
            <SpeakerButton video />
            <button type="button" className="call-control-button" aria-pressed={isMuted}
                aria-label={isMuted ? "Unmute" : "Mute"} onClick={onMute}>{isMuted ? <MicOff/> : <Mic/>}</button>
            <button type="button" className="call-control-button" disabled={flipping} aria-pressed={isCameraOff}
                aria-label={isCameraOff ? "Turn camera on" : "Turn camera off"} onClick={onCamera}>
                {isCameraOff ? <VideoOff/> : <Video/>}
            </button>
            <button type="button" className="call-control-button" aria-label="Flip camera"
                disabled={flipping || isCameraOff} onClick={flip}><SwitchCamera/></button>
            <button type="button" className="end-call-button" aria-label="End call" onClick={onEndCall}>
                <PhoneOff/>
            </button>
        </div>
    </div>;
}

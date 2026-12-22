import useCallPlayback from "../../hooks/useCallPlayback";

export default function CallAudio({ stream }) {
    const audio = useCallPlayback(stream, "audio");
    return <>
        <audio ref={audio.player} autoPlay/>
        {audio.blocked && <button type="button" className="call-sound" onClick={audio.retry}>Tap for sound</button>}
    </>;
}

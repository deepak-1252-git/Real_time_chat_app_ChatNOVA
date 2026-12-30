import { useLayoutEffect, useRef, useState } from "react";
import { attachCallMedia } from "../components/calls/attachCallMedia";

export default function useCallPlayback(stream, kind, revision = 0) {
    const player = useRef(null);
    const playback = useRef(null);
    const [ready, setReady] = useState(false);
    const [blocked, setBlocked] = useState(false);
    useLayoutEffect(() => {
        setReady(false);
        setBlocked(false);
        if (!stream) return;
        playback.current = attachCallMedia(player.current, stream, kind, {
            onFrame: setReady, onBlocked: setBlocked
        });
        return () => {
            playback.current.detach();
            playback.current = null;
        };
    }, [stream, kind, revision]);
    return { player, ready, blocked, retry: () => playback.current?.play() };
}

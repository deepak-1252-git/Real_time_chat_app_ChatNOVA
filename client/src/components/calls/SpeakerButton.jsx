import { useEffect, useState } from "react";
import { Smartphone, Volume2 } from "lucide-react";
import { callMedia, hasCallMedia } from "../../android/callMedia";

export default function SpeakerButton({ video = false }) {
    const [on, setOn] = useState(false);
    const [pending, setPending] = useState(true);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!hasCallMedia) return;
        let active = true;
        callMedia.setSpeaker({ on: video, initial: true }).then(result => {
            if (active) setOn(result.on);
        }).catch(() => {
            if (active) setFailed(true);
        }).finally(() => {
            if (active) setPending(false);
        });
        return () => {
            active = false;
            callMedia.resetAudio().catch(() => {});
        };
    }, [video]);

    async function toggle() {
        if (pending) return;
        setPending(true);
        setFailed(false);
        try {
            const result = await callMedia.setSpeaker({ on: !on });
            setOn(result.on);
        } catch {
            setFailed(true);
        } finally {
            setPending(false);
        }
    }
    if (!hasCallMedia) return null;
    return <>
        <button type="button" className="call-control-button call-speaker" aria-label="Speaker"
            aria-pressed={on} disabled={pending} onClick={toggle} title={on ? "Turn speaker off" : "Turn speaker on"}>
            {on ? <Volume2 size={21} /> : <Smartphone size={21} />}
        </button>
        {failed && <span role="status" className="call-route-error">Audio output unavailable</span>}
    </>;
}

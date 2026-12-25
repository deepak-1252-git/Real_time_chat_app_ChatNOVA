import { useEffect, useEffectEvent, useRef } from "react";
import { callMedia, hasCallMedia } from "../android/callMedia";
import { matchingDecision } from "../android/callDecision";

// A notification can wake the app before auth/socket recovery. Match it only
// against a live invitation delivered to this signed-in account.
export default function useNativeDecision(id, owner, media, onChoice) {
    const decide = useEffectEvent(onChoice);
    const handled = useRef(null);
    useEffect(() => {
        if (!hasCallMedia || !id || !owner) return;
        let active = true;
        async function check() {
            if (document.hidden || !active || handled.current === id) return;
            const item = await callMedia.incoming().catch(() => null);
            const choice = matchingDecision(item, id, owner, media);
            if (!active || !choice || handled.current === id || document.hidden) return;
            handled.current = id;
            decide(choice);
        }
        window.addEventListener("chatnova-call-visit", check);
        window.addEventListener("chatnova-resume", check);
        document.addEventListener("visibilitychange", check);
        check();
        return () => {
            active = false;
            window.removeEventListener("chatnova-call-visit", check);
            window.removeEventListener("chatnova-resume", check);
            document.removeEventListener("visibilitychange", check);
        };
    }, [id, owner, media]);
}

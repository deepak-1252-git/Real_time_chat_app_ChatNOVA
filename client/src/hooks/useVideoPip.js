import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { callMedia, hasCallMedia } from "../android/callMedia";
import { useMobileBack } from "./useMobileBack";

// Also cover the inbox between a remote hang-up and Android dismissing PiP.
if (hasCallMedia) {
    window.addEventListener("chatnova-pip-enter", () => { document.body.dataset.callPip = "true"; });
    window.addEventListener("chatnova-pip-exit", () => { delete document.body.dataset.callPip; });
}

export default function useVideoPip(onEnd) {
    const [supported, setSupported] = useState(false);
    const [error, setError] = useState(false);
    const end = useRef(onEnd);
    useLayoutEffect(() => { end.current = onEnd; });
    useEffect(() => {
        if (!hasCallMedia) return;
        let mounted = true;
        const dismiss = () => end.current();
        window.addEventListener("chatnova-pip-dismiss", dismiss);
        callMedia.video({ active: true }).then(result => {
            if (mounted) setSupported(result.supported);
        }).catch(() => {});
        return () => {
            mounted = false;
            window.removeEventListener("chatnova-pip-dismiss", dismiss);
            callMedia.video({ active: false }).catch(() => {});
        };
    }, []);
    function minimize() {
        if (!supported) return;
        setError(false);
        callMedia.minimize().catch(() => setError(true));
    }
    useMobileBack(hasCallMedia, minimize);
    return { supported, minimize, error };
}

import { useCallback } from "react";
import { usePrivateRead } from "./usePrivateRead";
import { socialProfile } from "./api";
import "../../styles/social-intro.css";

export default function SharedIntro({ owner }) {
    const read = useCallback(signal => socialProfile(owner, { signal }), [owner]);
    const [result, refresh] = usePrivateRead(["intro", owner], read);

    return <div className="social-shared-intro">
        {result?.value?.intro ? <p>{result.value.intro}</p> : <p role="status">{result?.message ||
            (navigator.onLine ? "Checking intro…" : "Reconnect to view this intro.")}</p>}
        {result?.retry && <button type="button" onClick={refresh}>Try again</button>}
    </div>;
}

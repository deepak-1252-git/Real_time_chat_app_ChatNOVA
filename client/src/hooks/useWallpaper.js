import { useEffect, useState, useSyncExternalStore } from "react";
import { defaultDesign, wallpaperKey, readDesign } from "../components/chat/wallpapers";

function subscribe(refresh) {
    window.addEventListener("storage", refresh);
    window.addEventListener("chatnova-wallpaper", refresh);
    return () => {
        window.removeEventListener("storage", refresh);
        window.removeEventListener("chatnova-wallpaper", refresh);
    };
}

export function useWallpaper(owner, kind = "default", peer, seat) {
    const [keys, setKeys] = useState(null);
    useEffect(() => {
        let cancelled = false;
        const main = wallpaperKey(owner, "default");
        const current = kind === "default" ? main : wallpaperKey(owner, kind, peer, seat);
        Promise.all([main, current]).then(([base, key]) => {
            if (!cancelled) setKeys({ owner, kind, peer, seat, base, key });
        });
        return () => { cancelled = true; };
    }, [owner, kind, peer, seat]);
    const ready = keys && keys.owner === owner && keys.kind === kind && keys.peer === peer && keys.seat === seat;
    const main = ready ? keys.base : null;
    const key = ready ? keys.key : null;
    const base = useSyncExternalStore(subscribe, () => readDesign(main)) || defaultDesign;
    const value = useSyncExternalStore(subscribe, () => readDesign(key));
    return { key, ready, base, value, design: value || base, global: kind === "default" };
}

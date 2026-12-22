import { useEffect, useEffectEvent, useState } from "react";

const threshold = 76;

// Only claim downward motion that starts at the top of this list. Leave normal
// scrolling, system edge gestures and sideways tab navigation alone.
export function usePullToRefresh(list, refresh, key) {
    const [distance, setDistance] = useState(0);
    const [pending, setPending] = useState(false);
    const run = useEffectEvent(async () => {
        setPending(true);
        try { await refresh(); }
        finally { setPending(false); }
    });
    useEffect(() => {
        const el = list.current;
        if (!el || pending) return;
        let start = null, pull = 0;
        function reset() {
            start = null;
            pull = 0;
            setDistance(0);
        }
        function begin(event) {
            reset();
            if (el.scrollTop > 0 || event.touches.length !== 1 || event.target.closest("input, textarea, select")) return;
            const { clientX: x, clientY: y } = event.touches[0];
            if (x > 28 && x < window.innerWidth - 28) start = { x, y };
        }
        function move(event) {
            if (!start) return;
            if (event.touches.length !== 1 || el.scrollTop > 0) return reset();
            const dx = Math.abs(event.touches[0].clientX - start.x);
            const dy = event.touches[0].clientY - start.y;
            if (!pull && Math.max(dx, Math.abs(dy)) < 7) return;
            if (dy <= 0 || dx > dy * .8) return reset();
            if (event.cancelable) event.preventDefault();
            pull = Math.min(threshold + 18, dy);
            setDistance(pull);
        }
        function finish(event) {
            const ready = start && pull >= threshold && !event.touches.length;
            reset();
            if (ready) void run();
        }
        el.addEventListener("touchstart", begin, { passive: true });
        el.addEventListener("touchmove", move, { passive: false });
        el.addEventListener("touchend", finish);
        el.addEventListener("touchcancel", reset);
        return () => {
            el.removeEventListener("touchstart", begin);
            el.removeEventListener("touchmove", move);
            el.removeEventListener("touchend", finish);
            el.removeEventListener("touchcancel", reset);
            reset();
        };
    }, [list, key, pending]);
    return { pending, distance, ready: distance >= threshold };
}

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { storyClock, storyDuration, tapAction } from "./storyPlayback";

export function useStoryPlayback(running, onNext, onPrevious, onToggle) {
    const [clock] = useState(storyClock);
    const progress = useRef(null);
    const press = useRef(null);
    const [holding, setHolding] = useState(false);
    const [away, setAway] = useState(() => document.hidden || !document.hasFocus());
    const playing = running && !away && !holding;

    function release() {
        press.current = null;
        setHolding(false);
    }

    useEffect(() => {
        function suspend() {
            release();
            setAway(true);
        }
        function sync() {
            if (document.hidden || !document.hasFocus()) suspend();
            else setAway(false);
        }
        window.addEventListener("blur", suspend);
        window.addEventListener("focus", sync);
        window.addEventListener("pagehide", suspend);
        window.addEventListener("pageshow", sync);
        document.addEventListener("visibilitychange", sync);
        return () => {
            window.removeEventListener("blur", suspend);
            window.removeEventListener("focus", sync);
            window.removeEventListener("pagehide", suspend);
            window.removeEventListener("pageshow", sync);
            document.removeEventListener("visibilitychange", sync);
        };
    }, []);

    const finish = useEffectEvent(() => { if (playing) onNext(); });
    useLayoutEffect(() => {
        if (!playing) return;
        let frame;
        clock.start(performance.now());
        function draw(now) {
            const value = clock.read(now);
            progress.current.value = value;
            if (value < storyDuration) frame = requestAnimationFrame(draw);
            else finish();
        }
        frame = requestAnimationFrame(draw);
        return () => {
            cancelAnimationFrame(frame);
            clock.pause(performance.now());
        };
    }, [clock, playing]);

    function point(event) {
        const rect = event.currentTarget.getBoundingClientRect();
        return { time: performance.now(), x: event.clientX - rect.left, y: event.clientY - rect.top };
    }
    const gestures = {
        onPointerDown(event) {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            press.current = { ...point(event), id: event.pointerId };
            setHolding(true);
        },
        onPointerUp(event) {
            if (press.current?.id !== event.pointerId) return;
            const action = tapAction(press.current, point(event), event.currentTarget.clientWidth);
            release();
            if (action === "previous") onPrevious();
            if (action === "next") onNext();
            if (action === "toggle") onToggle();
        },
        onLostPointerCapture: release,
        onPointerCancel: release,
        onContextMenu: event => event.preventDefault()
    };
    return { progress, gestures, holding };
}

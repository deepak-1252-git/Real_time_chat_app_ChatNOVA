import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { hasMobileLayer } from "./useMobileBack";
import { adjacent, positions, spring, swipeTarget } from "./inboxGestures";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(fn) {
    reduced.addEventListener("change", fn);
    return () => reduced.removeEventListener("change", fn);
}

function ownsGesture(element, root) {
    if (element.closest('.message-bubble,.nova-tools,.hold-mic,input,textarea,select,video,audio,[contenteditable="true"],[role="slider"],.nova-rail,.story-strip,.inbox-menu,.activity-views,dialog,[role="dialog"]')) return true;
    for (let el = element; el && el !== root; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    }
    return false;
}

function paint(node, from, to, progress) {
    const { first, next, indicator } = positions(from, to, progress);
    node.style.setProperty("--first-x", first + "%");
    node.style.setProperty("--next-x", next + "%");
    node.style.setProperty("--drag-slot", String(indicator));
}

function reset(node) {
    for (const key of ["--first-x", "--next-x", "--drag-slot"]) node.style.removeProperty(key);
}

// Keep both real, keyed surfaces for a drag or a tap transition. Only the
// committed route is interactive. Animation frames never rerender a timeline.
export function useTabSwipe(active, navigate, enabled) {
    const frame = useRef(null);
    const drag = useRef(null);
    const [deck, setDeck] = useState({ at: active });
    const reduce = useSyncExternalStore(subscribe, () => reduced.matches);
    const open = useEffectEvent(tab => navigate(tab));
    const animate = enabled && !reduce;
    if (deck.at !== active) {
        setDeck(active && deck.at && animate ?
            { at: active, from: deck.at, to: active, settle: true } : { at: active });
    }

    useLayoutEffect(() => {
        const node = frame.current;
        if (!node) return;
        if (!deck.to || !animate) {
            reset(node);
            drag.current = null;
            if (deck.to) setDeck({ at: active });
            return;
        }
        const { from, to } = deck;
        const gesture = drag.current;
        const start = gesture?.from === from && gesture.to === to ? gesture.progress : 0;
        paint(node, from, to, start);
        if (!deck.settle) return;
        const end = active === to ? 1 : 0;
        let raf;
        const began = performance.now();
        function tick(time) {
            const t = (time - began) / 320;
            paint(node, from, to, start + (end - start) * spring(t));
            if (t < 1) raf = requestAnimationFrame(tick);
            else setDeck({ at: active });
        }
        raf = requestAnimationFrame(tick);
        return () => { cancelAnimationFrame(raf); reset(node); drag.current = null; };
    }, [deck, active, animate]);

    useEffect(() => {
        if (!active || !enabled || deck.settle) return;
        const node = frame.current;
        let start = null;
        const blocked = () => hasMobileLayer() || document.querySelector('dialog[open],[role="dialog"],[role="menu"]');
        function cancel() {
            start = null;
            if (drag.current) setDeck({ ...drag.current, at: active, settle: true });
        }
        function begin(event) {
            if (start || event.touches.length !== 1) return cancel();
            if (blocked() || ownsGesture(event.target, node)) return;
            const touch = event.touches[0], width = node.clientWidth;
            if (touch.clientX <= 28 || touch.clientX >= width - 28) return;
            start = { x: touch.clientX, y: touch.clientY, width };
        }
        function move(event) {
            if (!start) return;
            if (event.touches.length !== 1 || event.defaultPrevented || blocked()) return cancel();
            const touch = event.touches[0];
            const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
            if (!drag.current && Math.max(Math.abs(dx), Math.abs(dy)) < 9) return;
            if (!drag.current && Math.abs(dx) < 1.65 * Math.abs(dy)) return cancel();
            const to = adjacent(active, dx);
            if (!to || (drag.current && drag.current.to !== to)) return cancel();
            if (event.cancelable) event.preventDefault();
            if (reduce) return;
            const progress = Math.min(1, Math.abs(dx) / start.width);
            if (!drag.current) setDeck({ at: active, from: active, to });
            drag.current = { from: active, to, progress };
            paint(node, active, to, progress);
        }
        function end(event) {
            if (!start || event.touches.length || !event.changedTouches.length || blocked()) return cancel();
            const touch = event.changedTouches[0];
            const to = swipeTarget(active, start, { x: touch.clientX, y: touch.clientY });
            if (event.cancelable && (to || drag.current)) event.preventDefault();
            if (!to || (drag.current && drag.current.to !== to)) return cancel();
            start = null;
            open(to);
        }
        node.addEventListener("touchstart", begin, { passive: true });
        node.addEventListener("touchmove", move, { passive: false });
        node.addEventListener("touchcancel", cancel);
        node.addEventListener("touchend", end, { passive: false });
        window.addEventListener("resize", cancel);
        return () => {
            node.removeEventListener("touchstart", begin);
            node.removeEventListener("touchmove", move);
            node.removeEventListener("touchcancel", cancel);
            node.removeEventListener("touchend", end);
            window.removeEventListener("resize", cancel);
        };
    }, [active, enabled, reduce, deck.settle]);
    return { frame, pages: animate && deck.to ? [deck.from, deck.to] : [active] };
}

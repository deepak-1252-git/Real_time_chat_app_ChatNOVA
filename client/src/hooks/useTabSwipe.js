import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { hasMobileLayer, usePhone } from "./useMobileBack";
import { swipeTarget, tabDirection } from "./inboxGestures";

function ownsGesture(element, root) {
    if (element.closest('.message-bubble,.nova-tools,.hold-mic,input,textarea,select,video,audio,[contenteditable="true"],[role="slider"],.nova-rail,.story-strip,.inbox-menu,.activity-views,dialog,[role="dialog"]')) return true;
    for (let node = element; node && node !== root; node = node.parentElement) {
        if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
    }
    return false;
}

export function useTabSwipe(active, navigate) {
    const frame = useRef(null);
    const previous = useRef(active);
    const phone = usePhone();
    const open = useEffectEvent(tab => navigate(tab));

    useLayoutEffect(() => {
        const direction = tabDirection(previous.current, active);
        previous.current = active;
        if (!phone || !direction || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        // On first visit React may mount a Suspense fallback before the tab.
        const root = frame.current;
        const selector = active === "inbox" ? ":scope > .chat-sidebar" : ':scope > main:not([role="status"])';
        let animation;
        const observer = new MutationObserver(slide);
        function slide() {
            const surface = root.querySelector(selector);
            if (!surface) return;
            observer.disconnect();
            animation = surface.animate?.([
                { transform: "translateX(" + direction * 22 + "%)", opacity: .55 },
                { transform: "translateX(0)", opacity: 1 }
            ], { duration: 210, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
        observer.observe(root, { childList: true });
        slide();
        return () => { observer.disconnect(); animation?.cancel(); };
    }, [phone, active]);

    useEffect(() => {
        if (!phone || !active) return;
        const node = frame.current;
        let start;
        const blocked = () => hasMobileLayer() || document.querySelector('dialog[open], [role="dialog"], [role="menu"]');
        function cancel() { start = null; }
        function begin(event) {
            cancel();
            if (event.touches.length !== 1 || blocked() || ownsGesture(event.target, node)) return;
            const first = event.touches[0];
            start = { x: first.clientX, y: first.clientY, width: window.innerWidth, time: event.timeStamp };
        }
        function move(event) {
            if (!start) return;
            const touch = event.touches[0];
            if (event.touches.length !== 1 || event.defaultPrevented ||
                Math.abs(touch.clientY - start.y) > Math.max(12, Math.abs(touch.clientX - start.x))) cancel();
        }
        function end(event) {
            const first = start;
            cancel();
            if (!first || event.touches.length || event.timeStamp - first.time > 750 || blocked()) return;
            const last = event.changedTouches[0];
            const target = swipeTarget(active, first, { x: last.clientX, y: last.clientY });
            if (target) {
                if (event.cancelable) event.preventDefault();
                open(target);
            }
        }
        node.addEventListener("touchstart", begin, { passive: true });
        node.addEventListener("touchmove", move, { passive: true });
        node.addEventListener("touchcancel", cancel);
        node.addEventListener("touchend", end, { passive: false });
        return () => {
            node.removeEventListener("touchstart", begin);
            node.removeEventListener("touchmove", move);
            node.removeEventListener("touchcancel", cancel);
            node.removeEventListener("touchend", end);
        };
    }, [phone, active]);
    return frame;
}

import { useEffect } from "react";

const primary = ".inbox-rows,.community-feed,.activity-view,.person-view,.message-list,.group-messages";

// One capture listener covers lazy routes and nested scroll containers.
export function useScrollFeedback() {
    useEffect(() => {
        const timers = new Map();
        let source, frame;
        function clearBar() {
            frame?.style.removeProperty("--scroll-progress");
            frame?.removeAttribute("data-progress");
            source = frame = null;
        }
        function end(el) {
            el.removeAttribute("data-scrolling");
            timers.delete(el);
            if (el === source) clearBar();
        }
        function scroll(event) {
            const el = event.target === document ? document.documentElement : event.target;
            if (!(el instanceof HTMLElement)) return;
            if (el.matches(primary) && !el.closest("[inert],dialog")) {
                const range = el.scrollHeight - el.clientHeight;
                if (range > 0) {
                    source = el;
                    frame = el.closest(".chat-page");
                    frame?.style.setProperty("--scroll-progress", Math.max(0, Math.min(1, el.scrollTop / range)));
                    if (frame && !frame.hasAttribute("data-progress")) frame.setAttribute("data-progress", "");
                }
            }
            if (timers.has(el)) clearTimeout(timers.get(el));
            else el.setAttribute("data-scrolling", "");
            timers.set(el, setTimeout(() => end(el), 700));
        }
        document.addEventListener("scroll", scroll, true);
        return () => {
            document.removeEventListener("scroll", scroll, true);
            for (const [el, timer] of timers) {
                clearTimeout(timer);
                end(el);
            }
        };
    }, []);
}

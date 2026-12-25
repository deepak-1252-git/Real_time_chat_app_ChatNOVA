import { useLayoutEffect } from "react";

// Some mobile keyboards resize only the visual viewport. Follow it without
// changing layout while the user zooms or pans a magnified page.
export function useVisualViewport() {
    useLayoutEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const root = document.documentElement;
        const style = root.style;
        let width = window.innerWidth, baseline = window.innerHeight;
        function clear() {
            style.removeProperty("--visible-height");
            style.removeProperty("--visible-top");
            root.removeAttribute("data-keyboard");
        }
        function measure() {
            if (viewport.scale !== 1) return clear();
            // Android can shrink both viewports. Keep the height before focus.
            const editing = document.activeElement?.matches('textarea, input, [contenteditable="true"]');
            if (!editing || width !== window.innerWidth) baseline = window.innerHeight;
            width = window.innerWidth;
            root.toggleAttribute("data-keyboard", editing && baseline - viewport.height > 100);
            style.setProperty("--visible-height", viewport.height + "px");
            style.setProperty("--visible-top", viewport.offsetTop + "px");
        }
        measure();
        window.addEventListener("resize", measure);
        document.addEventListener("focusin", measure);
        document.addEventListener("focusout", measure);
        viewport.addEventListener("resize", measure);
        viewport.addEventListener("scroll", measure);
        return () => {
            window.removeEventListener("resize", measure);
            document.removeEventListener("focusin", measure);
            document.removeEventListener("focusout", measure);
            viewport.removeEventListener("resize", measure);
            viewport.removeEventListener("scroll", measure);
            clear();
        };
    }, []);
}

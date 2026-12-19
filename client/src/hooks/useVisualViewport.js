import { useLayoutEffect } from "react";

// Some mobile keyboards resize only the visual viewport. Follow it without
// changing layout while the user zooms or pans a magnified page.
export function useVisualViewport() {
    useLayoutEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const style = document.documentElement.style;
        function clear() {
            style.removeProperty("--visible-height");
            style.removeProperty("--visible-top");
        }
        function measure() {
            if (viewport.scale !== 1) return clear();
            style.setProperty("--visible-height", viewport.height + "px");
            style.setProperty("--visible-top", viewport.offsetTop + "px");
        }
        measure();
        viewport.addEventListener("resize", measure);
        viewport.addEventListener("scroll", measure);
        return () => {
            viewport.removeEventListener("resize", measure);
            viewport.removeEventListener("scroll", measure);
            clear();
        };
    }, []);
}

import { useSyncExternalStore } from "react";

const key = "chatnova_theme";
const system = window.matchMedia("(prefers-color-scheme: dark)");
const subscribers = new Set();
const preference = value => value === "light" || value === "dark" ? value : "system";

export function savedTheme() {
    try { return preference(localStorage.getItem(key)); }
    catch { return "system"; }
}

let selected = savedTheme();
function renderTheme() {
    const theme = selected === "system" ? (system.matches ? "dark" : "light") : selected;
    const body = document.body;
    body.dataset.chatnovaTheme = theme;
    document.documentElement.style.colorScheme = theme;
    // CSS minification can shorten #ffffff to #fff. Android needs six digits.
    const color = getComputedStyle(body).getPropertyValue("--bg-panel").trim()
        .replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/i, "#$1$1$2$2$3$3");
    document.querySelector('meta[name="theme-color"]').content = color;
    for (const update of subscribers) update();
}

export function applyTheme(value) {
    selected = preference(value);
    try { localStorage.setItem(key, selected); } catch { /* The current page can still switch themes. */ }
    renderTheme();
}

export function initializeTheme() {
    function sync(event) {
        if (event.key === key || event.key === null) {
            selected = savedTheme();
            renderTheme();
        }
    }
    renderTheme();
    system.addEventListener("change", renderTheme);
    window.addEventListener("storage", sync);
    if (import.meta.hot) import.meta.hot.dispose(() => {
        system.removeEventListener("change", renderTheme);
        window.removeEventListener("storage", sync);
    });
}

export function subscribeTheme(callback) {
    subscribers.add(callback);
    return () => subscribers.delete(callback);
}
export const resolvedTheme = () => document.body.dataset.chatnovaTheme;
export const useTheme = () => useSyncExternalStore(subscribeTheme, resolvedTheme);

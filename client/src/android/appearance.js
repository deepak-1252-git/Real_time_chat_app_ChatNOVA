import { SystemBars, registerPlugin } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";
import { App } from "@capacitor/app";
import { subscribeTheme, resolvedTheme } from "../theme";

const Appearance = registerPlugin("Appearance");

function syncBars() {
    const style = resolvedTheme() === "dark" ? Style.Dark : Style.Light;
    const color = document.querySelector('meta[name="theme-color"]').content;
    // Keep both plugins in sync across Android configuration changes.
    void Promise.allSettled([
        SystemBars.setStyle({ style }),
        StatusBar.setStyle({ style }),
        Appearance.setBarColor({ color })
    ]);
}

syncBars();
const unsubscribe = subscribeTheme(syncBars);
const listener = App.addListener("appStateChange", ({ isActive }) => {
    if (!isActive) window.dispatchEvent(new Event("chatnova-pause"));
    if (isActive) {
        syncBars();
        window.dispatchEvent(new Event("chatnova-resume"));
    }
});
if (import.meta.hot) import.meta.hot.dispose(() => {
    unsubscribe();
    void listener.then(handle => handle.remove());
});

// Reveal the rendered wordmark or destination without delaying a fast session.
requestAnimationFrame(() => requestAnimationFrame(() => {
    void SplashScreen.hide({ fadeOutDuration: 100 }).catch(() => {});
}));

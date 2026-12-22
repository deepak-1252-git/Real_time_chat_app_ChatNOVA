import { App } from "@capacitor/app";
import { restorePhone } from "./phoneCache";
import { cache } from "../cache/client";

// The native foreground event owns resume refetches. Do not duplicate them
// through the browser focus manager.
cache.setDefaultOptions({ queries: { ...cache.getDefaultOptions().queries, refetchOnWindowFocus: false } });
restorePhone().catch(() => {}).then(async () => {
    await import("../main.jsx");
    await import("./appearance");
});

App.addListener("backButton", async ({ canGoBack }) => {
    const setup = document.querySelector("dialog[data-android-setup][open]");
    if (setup) {
        setup.dispatchEvent(new Event("cancel", { cancelable: true }));
        return;
    }
    const inbox = location.pathname === "/chat" && !location.search && !history.state?.usr?.chatPeer;
    if (history.state?.chatnovaLayer || (!inbox && canGoBack && history.state?.idx > 0)) {
        history.back();
    } else if (location.pathname === "/chat" && (location.search || history.state?.usr?.chatPeer)) {
        location.replace("/chat");
    } else if (location.pathname.startsWith("/posts/") || location.pathname.startsWith("/stories")) {
        location.replace("/chat?view=feed");
    } else {
        await App.minimizeApp();
    }
});

import { App } from "@capacitor/app";
import "../main.jsx";

App.addListener("backButton", async ({ canGoBack }) => {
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

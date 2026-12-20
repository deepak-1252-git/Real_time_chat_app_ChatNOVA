import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { android } from "../android/bridge";
import { createMobileHistory } from "./mobileHistory.js";

const phone = window.matchMedia("(width < 768px)");
function subscribe(listener) {
    phone.addEventListener("change", listener);
    return () => phone.removeEventListener("change", listener);
}
export function usePhone() {
    return useSyncExternalStore(subscribe, () => phone.matches);
}

const mobileHistory = createMobileHistory(window.history);
window.addEventListener("popstate", mobileHistory.onPop, true);
export const hasMobileLayer = mobileHistory.hasLayer;

export function useMobileBack(active, dismiss) {
    const callback = useRef(dismiss);
    useLayoutEffect(() => { callback.current = dismiss; });
    useLayoutEffect(() => {
        if (!active) return;
        // Android Back also applies to landscape and tablet dialogs.
        if (android) return mobileHistory.register(() => callback.current());
        let unregister;
        function update() {
            unregister?.();
            unregister = phone.matches ? mobileHistory.register(() => callback.current()) : null;
        }
        update();
        const unsubscribe = subscribe(update);
        return () => {
            unsubscribe();
            unregister?.();
        };
    }, [active]);
}

export function useDialogBack(dialog, active = true) {
    // Reuse the native Escape path, including draft and in-flight guards.
    useMobileBack(active, () => dialog.current?.dispatchEvent(new Event("cancel", { cancelable: true })));
}

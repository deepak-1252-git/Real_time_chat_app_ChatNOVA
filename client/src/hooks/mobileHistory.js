// All sheets on a route share one temporary entry. The URL and React Router
// state stay intact, so a single Back dismisses only the topmost sheet.
export function createMobileHistory(history) {
    const layers = new Set();
    const hasLayer = () => Boolean(history.state?.chatnovaLayer);
    let base = hasLayer() ? history.state : null;
    let returning = false;

    function sync() {
        if (returning) return;
        if (layers.size && !hasLayer()) {
            base = history.state;
            history.pushState({ ...base, chatnovaLayer: true }, "");
        } else if (!layers.size && hasLayer()) {
            // A close button, Escape or a resize already dismissed the sheet.
            returning = true;
            history.back();
        }
    }

    function onPop(event) {
        if (event.state?.chatnovaLayer && !layers.size) {
            // Forward navigation must not restore a dismissed sheet.
            const state = { ...event.state };
            delete state.chatnovaLayer;
            history.replaceState(state, "");
            return;
        }
        if (!base || event.state?.key !== base.key || event.state?.idx !== base.idx) return;
        if (!returning && !layers.size) return;
        event.stopImmediatePropagation();
        const top = Array.from(layers).at(-1);
        const dismiss = returning ? undefined : top;
        returning = false;
        base = null;
        dismiss?.();
        // The handler may open a confirmation or keep a busy dialog open.
        setTimeout(sync, 0);
    }

    function register(dismiss) {
        layers.add(dismiss);
        // Coalesce StrictMode remounts and swaps between dialogs.
        queueMicrotask(sync);
        return () => {
            layers.delete(dismiss);
            queueMicrotask(sync);
        };
    }

    if (hasLayer()) queueMicrotask(sync);
    return { register, hasLayer, onPop };
}

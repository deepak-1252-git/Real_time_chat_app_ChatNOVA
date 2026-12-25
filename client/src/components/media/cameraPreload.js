export const loadCamera = () => import("./CameraDialog");

export function preloadCamera(win = window, load = loadCamera) {
    const connection = win.navigator.connection;
    if (connection?.saveData || ["slow-2g", "2g"].includes(connection?.effectiveType)) return;
    const run = () => {
        if (!win.document.hidden) load().catch(() => {});
    };
    if (win.requestIdleCallback) {
        const job = win.requestIdleCallback(run, { timeout: 3500 });
        return () => win.cancelIdleCallback(job);
    }
    const job = win.setTimeout(run, 1400);
    return () => win.clearTimeout(job);
}

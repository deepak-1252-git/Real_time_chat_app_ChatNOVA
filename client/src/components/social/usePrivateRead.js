import { useEffect, useState } from "react";
import socket from "../../socket";

const noEvents = [];

export function usePrivateRead(read, additionalEvents = noEvents) {
    const [result, setResult] = useState(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let pending;
        function clear() {
            pending?.abort();
            pending = null;
            setResult(null);
        }
        async function load() {
            if (document.hidden || !navigator.onLine) {
                clear();
                return;
            }
            if (pending) return;
            const controller = new AbortController();
            pending = controller;
            const deadline = window.setTimeout(() => {
                if (controller.signal.aborted) return;
                controller.abort();
                setResult({ message: "Could not refresh. Try again.", retry: true });
            }, 8000);
            try {
                const value = await read(controller.signal);
                if (!controller.signal.aborted) setResult({ value });
            } catch (err) {
                if (!controller.signal.aborted) setResult({ message: err.message, retry: err.status !== 404 });
            } finally {
                window.clearTimeout(deadline);
                if (pending === controller) pending = null;
            }
        }
        function recheck() { clear(); load(); }
        function restore(event) { if (event.persisted) recheck(); }
        recheck();
        for (const event of additionalEvents) socket.on(event, recheck);
        socket.on("followsChanged", recheck);
        socket.on("connect", recheck);
        socket.on("disconnect", clear);
        window.addEventListener("pagehide", clear);
        window.addEventListener("pageshow", restore);
        window.addEventListener("offline", clear);
        window.addEventListener("online", recheck);
        window.addEventListener("focus", recheck);
        document.addEventListener("visibilitychange", recheck);
        const timer = window.setInterval(load, 15000);
        return () => {
            pending?.abort();
            window.clearInterval(timer);
            for (const event of additionalEvents) socket.off(event, recheck);
            socket.off("followsChanged", recheck);
            socket.off("connect", recheck);
            socket.off("disconnect", clear);
            window.removeEventListener("pagehide", clear);
            window.removeEventListener("pageshow", restore);
            window.removeEventListener("offline", clear);
            window.removeEventListener("online", recheck);
            window.removeEventListener("focus", recheck);
            document.removeEventListener("visibilitychange", recheck);
        };
    }, [read, attempt, additionalEvents]);

    return [result, () => setAttempt(n => n + 1)];
}

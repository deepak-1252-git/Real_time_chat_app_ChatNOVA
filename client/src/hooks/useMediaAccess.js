import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";
import { callMedia, hasCallMedia } from "../android/callMedia";

export function useMediaAccess(camera, microphone) {
    const [state, setState] = useState(hasCallMedia ? "checking" : "granted");
    const [devices, setDevices] = useState("");
    const pending = useRef(false);

    const check = useCallback(async (request = false) => {
        if (!hasCallMedia || pending.current) return;
        pending.current = true;
        if (request) setState("checking");
        try {
            const options = { camera, microphone };
            const reply = request ? await callMedia.authorize(options) : await callMedia.inspect(options);
            const names = Object.keys(options).filter(name => options[name]);
            const missing = names.filter(name => reply[name] !== "granted");
            const denied = missing.filter(name => reply[name] === "denied");
            setDevices((denied.length ? denied : missing).join(" and "));
            setState(denied.length ? "denied" : missing.length ? "prompt" : "granted");
        } catch {
            setState("error");
        } finally {
            pending.current = false;
        }
    }, [camera, microphone]);

    useEffect(() => {
        if (!hasCallMedia) return;
        check();
        const resume = App.addListener("appStateChange", ({ isActive }) => { if (isActive) check(); });
        const focus = () => check();
        window.addEventListener("focus", focus);
        return () => {
            window.removeEventListener("focus", focus);
            resume.then(handle => handle.remove()).catch(() => {});
        };
    }, [check]);

    async function act() {
        if (state !== "denied") return check(state === "prompt");
        try { await callMedia.settings(); }
        catch { setState("error"); }
    }

    return { native: hasCallMedia, ready: state === "granted", state, devices, act, check };
}

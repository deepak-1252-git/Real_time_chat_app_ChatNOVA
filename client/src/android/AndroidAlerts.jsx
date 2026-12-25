import { callMedia, hasCallMedia } from "./callMedia";
import { useEffect, useState, useSyncExternalStore } from "react";
import { subscribePush, getPushState, enablePush, disablePush, openAlertSettings } from "./notifications";

const descriptions = {
    checking: "Checking this device…",
    unavailable: "This build does not include Firebase configuration.",
    registering: "Connecting this device…",
    blocked: "Allow notifications in Android settings, then try again.",
    enabled: "Alerts are on for calls, messages, groups, requests and activity. Names and message text stay hidden.",
    disabled: "Get alerts on this phone, even when ChatNOVA is open.",
    removing: "Turning off alerts…",
    server: "The server hasn’t enabled push yet. Try again after setup.",
    failed: "Could not connect this phone. Try again.",
    "remove-failed": "Could not turn off alerts. Try again."
};

export default function AndroidAlerts() {
    const state = useSyncExternalStore(subscribePush, getPushState);
    const enabled = state === "enabled" || state === "remove-failed";
    const [fullScreen, setFullScreen] = useState(null);
    const [error, setError] = useState(false);
    useEffect(() => {
        if (!enabled || !hasCallMedia) return;
        let active = true;
        function refresh() {
            callMedia.callSettings().then(info => { if (active) setFullScreen(info.allowed); }).catch(() => {});
        }
        refresh();
        window.addEventListener("chatnova-resume", refresh);
        return () => { active = false; window.removeEventListener("chatnova-resume", refresh); };
    }, [enabled]);
    return <div className="settings-card">
        <div className="settings-row">
            <div>
                <strong>Android notifications</strong>
                <span role="status">{descriptions[state]}</span>
            </div>
            {state === "blocked" ? <button type="button" className="primary"
                onClick={openAlertSettings}>Open settings</button> :
            <button type="button" className={"settings-switch" + (enabled ? " is-on" : "")}
                role="switch" aria-label="Android notifications" aria-checked={enabled}
                disabled={["checking", "unavailable", "registering", "removing"].includes(state)}
                onClick={() => enabled ? disablePush() : enablePush()}><span /></button>}
        </div>
        {enabled && fullScreen === false && <div className="settings-row">
            <div><strong>Full-screen calls</strong>
                <span>{error ? "Open special app access in Android settings." :
                    "Allow incoming calls on your lock screen. You can still use notification buttons."}</span>
            </div>
            <button type="button" className="primary"
                onClick={() => callMedia.fullScreenSettings().catch(() => setError(true))}>Open settings</button>
        </div>}
    </div>;
}

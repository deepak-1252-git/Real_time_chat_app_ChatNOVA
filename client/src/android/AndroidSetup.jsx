import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { enablePush, getPushState, promptKey, subscribePush } from "./notifications";
import { later, offer, releaseReader, rememberInstall, showChanges } from "./updatePolicy";
import current from "../../android/release.json";
import "./androidSetup.css";

const updates = registerPlugin("AppUpdates");
const readRelease = releaseReader(localStorage, async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        return await fetch(import.meta.env.VITE_API_URL + "/api/app/version", {
            cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal
        });
    } finally {
        clearTimeout(timeout);
    }
});

function Sheet({ title, close, children }) {
    const ref = useRef(null);
    useLayoutEffect(() => {
        const dialog = ref.current;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return <dialog className="android-setup" data-android-setup="" ref={ref} aria-labelledby="setup-title"
        onCancel={event => { event.preventDefault(); close?.(); }}>
        <header><img width="30" height="30" src="/nova.svg" alt="" />ChatNOVA</header>
        <h2 id="setup-title">{title}</h2>
        {children}
    </dialog>;
}

function Notes({ notes }) {
    return <ul>{notes.map((note, index) => <li key={index}>{note}</li>)}</ul>;
}

function Update({ release, dismiss }) {
    const [phase, setPhase] = useState("ready");
    const [progress, setProgress] = useState(0);
    const busy = phase === "busy";
    const close = release.required || busy ? null : dismiss;
    const sources = phase === "sources";
    const failed = phase === "error" || phase === "verification";
    const debug = phase === "debug";

    useEffect(() => {
        const handle = updates.addListener("progress", event => setProgress(event.percent));
        function resume() {
            if (sources) updates.status().then(info => {
                if (info.allowed) setPhase("ready");
            }).catch(() => setPhase("error"));
        }
        window.addEventListener("chatnova-resume", resume);
        return () => {
            window.removeEventListener("chatnova-resume", resume);
            handle.then(listener => listener.remove()).catch(() => {});
        };
    }, [sources]);

    async function start() {
        setProgress(0);
        setPhase("busy");
        try {
            const info = await updates.status();
            if (info.debug) return setPhase("debug");
            if (!info.allowed) return setPhase("sources");
            await updates.install(release);
            setPhase("ready");
        } catch (error) {
            setPhase(error.code === "VERIFICATION" ? "verification" : "error");
        }
    }

    return <Sheet title={release.required ? "Update required" : "Update available"} close={close}>
        <p>Version {release.versionName} · {(release.sizeBytes / 1048576).toFixed(1)} MB</p>
        {sources ? <p>To install from ChatNOVA, enable “Allow from this source” in Android settings.
            Return here and tap Update. Android will ask before installing. You can also download from GitHub in your browser.</p> :
            <><strong>What’s new</strong><Notes notes={release.notes} /></>}
        {busy && <div role="status">
            <progress value={progress} max="100" aria-label="Downloading update" />
            {progress === 100 ? "Checking the update…" : "Downloading… " + progress + "%"}
        </div>}
        {failed && <p role="alert">{phase === "verification" ?
            "The APK or signing certificate does not match. Installation stopped." :
            "Couldn’t finish the update. Check your connection and free space."}</p>}
        {debug && <p role="status">This is a debug build. A production APK uses a different signing key.
            Back up local drafts before switching builds. Uninstalling clears local data.</p>}
        <footer>
            {close && <button onClick={close}>Later</button>}
            {(sources || phase === "error" || debug) && <button
                onClick={() => updates.browser({ versionName: release.versionName }).catch(() => setPhase("error"))}>
                Open in browser</button>}
            {sources ? <button className="accept" onClick={() => updates.sources().catch(() => setPhase("error"))}>
                Open settings</button> :
                !busy && !debug && <button className="accept" onClick={start}>{failed ? "Try again" : "Update"}</button>}
        </footer>
    </Sheet>;
}

export default function AndroidSetup() {
    const push = useSyncExternalStore(subscribePush, getPushState);
    const [status, setStatus] = useState(null);
    const [dismissed, setDismissed] = useState(false);
    const [prompt, setPrompt] = useState(false);
    useEffect(() => {
        let active = true;
        async function check() {
            try {
                const info = await App.getInfo();
                const code = Number(info.build);
                if (!active) return;
                if (!Number.isInteger(code) || code < 1) throw new Error("Unknown installed version");
                const native = await updates.status().catch(() => ({}));
                const release = await readRelease();
                if (!active) return;
                const changes = showChanges(code, !!native.upgraded, localStorage);
                if (!changes) rememberInstall(code, localStorage);
                setStatus({ code, changes, release: offer(release, code, localStorage) });
            } catch {
                // A failed check must not interrupt sign-in or access to cached chats.
                if (active) setStatus(previous => previous ?? {});
            }
        }
        check();
        window.addEventListener("chatnova-resume", check);
        window.addEventListener("online", check);
        return () => {
            active = false;
            window.removeEventListener("chatnova-resume", check);
            window.removeEventListener("online", check);
        };
    }, []);

    useEffect(() => {
        if (push !== "disabled" || dismissed || !status || status.release || status.changes ||
            localStorage.getItem(promptKey)) return;
        const timer = setTimeout(() => {
            if (!document.hidden && !document.querySelector("dialog[open]")) setPrompt(true);
        }, 800);
        return () => clearTimeout(timer);
    }, [push, status, dismissed]);

    if (!status) return null;
    if (status.release) return <Update key={status.release.latestVersionCode} release={status.release} dismiss={() => {
        later(status.release, localStorage);
        setDismissed(true);
        setStatus({ ...status, release: null, changes: false });
    }} />;
    if (status.changes && !dismissed) {
        function done() {
            rememberInstall(status.code, localStorage);
            setStatus({ ...status, changes: false });
        }
        return <Sheet title={"What’s new in " + current.versionName} close={done}>
            <Notes notes={current.notes} />
            <footer><button className="accept" onClick={done}>Got it</button></footer>
        </Sheet>;
    }
    if (!prompt || dismissed || push !== "disabled") return null;
    function skip() {
        localStorage.setItem(promptKey, "1");
        setDismissed(true);
    }
    return <Sheet title="Get notified about new messages?" close={skip}>
        <p>Get alerts for messages, groups, requests and activity, even when ChatNOVA is open.
            Names and message text stay hidden. Change this anytime in Settings → Notifications.</p>
        <footer>
            <button onClick={skip}>Not now</button>
            <button className="accept" onClick={() => { skip(); void enablePush(); }}>Enable alerts</button>
        </footer>
    </Sheet>;
}

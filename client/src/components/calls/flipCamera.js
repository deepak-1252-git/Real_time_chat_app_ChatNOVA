// Keep the audio sender and the preview stream alive across lens changes.
export async function flipCamera(pc, stream, current, devices = navigator.mediaDevices) {
    const old = stream.getVideoTracks()[0];
    const sender = old && pc.getSenders().find(s => s.track === old);
    if (!sender || !current()) throw Error("Camera unavailable.");
    const settings = old.getSettings();
    const from = settings.facingMode || (/back|rear|environment/i.test(old.label) ? "environment" : "user");
    const to = from === "environment" ? "user" : "environment";
    const capture = async video => {
        const next = await devices.getUserMedia({ video, audio: false });
        const track = next.getVideoTracks()[0];
        if (!current() || !track || track.readyState !== "live") {
            next.getTracks().forEach(t => t.stop());
            throw Error("Camera unavailable.");
        }
        return track;
    };
    async function open() {
        try { return await capture({ facingMode: { exact: to } }); }
        catch (error) {
            if (!current() || !["NotFoundError", "OverconstrainedError", "TypeError"].includes(error.name)) throw error;
            const cameras = (await devices.enumerateDevices()).filter(d => d.kind === "videoinput" &&
                d.deviceId && d.deviceId !== settings.deviceId);
            const other = cameras.find(d => (to === "user" ? /front|user/i : /rear|back|environment/i).test(d.label)) || cameras[0];
            if (!other || !current()) throw error;
            return capture({ deviceId: { exact: other.deviceId } });
        }
    }
    async function install(next) {
        try {
            if (!current()) throw Error("Call ended.");
            next.enabled = old.enabled;
            await sender.replaceTrack(next);
            if (!current()) throw Error("Call ended.");
            stream.removeTrack(old);
            stream.addTrack(next);
            old.stop();
        } catch (error) { next.stop(); throw error; }
    }
    try {
        let next;
        try { next = await open(); }
        catch (error) {
            // Exclusive camera hardware can require release before acquisition.
            if (!current() || !["NotReadableError", "AbortError"].includes(error.name)) throw error;
            old.stop();
            next = await open();
        }
        await install(next);
        return next.getSettings().facingMode || to;
    } catch (error) {
        if (current() && old.readyState === "ended") {
            await install(await capture(settings.deviceId ?
                { deviceId: { exact: settings.deviceId } } : { facingMode: from }));
        }
        throw error;
    }
}

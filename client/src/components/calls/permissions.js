// Only check existing grants here. Unknown browser states must use manual setup.
export async function canStartDirectly(video, native, permissions) {
    try {
        if (native) {
            const result = await native.inspect({ microphone: true, camera: video });
            return result.microphone === "granted" && (!video || result.camera === "granted");
        }
        const devices = video ? ["microphone", "camera"] : ["microphone"];
        const states = await Promise.all(devices.map(name => permissions.query({ name })));
        return states.every(item => item.state === "granted");
    } catch { return false; }
}

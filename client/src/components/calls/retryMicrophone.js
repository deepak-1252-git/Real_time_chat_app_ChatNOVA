// Replace only the sending audio track. Keep the previous device open until
// replacement succeeds and never move a track into a newer call.
export async function retryMicrophone(pc, stream, current, capture) {
    const old = stream?.getAudioTracks()[0];
    const sender = old && pc?.getSenders().find(item => item.track === old);
    if (!sender || !current()) throw new Error("Call is no longer active.");
    if (!old.enabled) return; // Mute means no new microphone capture.
    const fresh = await capture({ audio: true, video: false });
    const replacement = fresh.getAudioTracks()[0];
    let installed = false;
    try {
        if (!replacement || replacement.readyState !== "live") throw new Error("Microphone unavailable.");
        replacement.enabled = false;
        if (!current() || !old.enabled || sender.track !== old) return;
        await sender.replaceTrack(replacement);
        if (!current()) return;
        // The mute button may have been pressed while replaceTrack was pending.
        replacement.enabled = old.enabled;
        stream.addTrack(replacement);
        stream.removeTrack(old);
        installed = true;
        old.stop();
    } finally {
        for (const track of fresh.getTracks()) {
            if (!installed || track !== replacement) track.stop();
        }
    }
}

// Only aggregate counts leave this function. Never collect a candidate
// address, device label, SDP, raw voice, or the contents of a stats report.
export function audioCounters(stats) {
    let received = 0, sent = 0, mic = null, remote = null;
    for (const row of stats.values()) {
        if ((row.kind || row.mediaType) !== "audio") continue;
        if (row.type === "inbound-rtp") {
            received += row.packetsReceived || 0;
            if (Number.isFinite(row.totalAudioEnergy)) remote = (remote || 0) + row.totalAudioEnergy;
        }
        if (row.type === "outbound-rtp") sent += row.packetsSent || 0;
        if (row.type === "media-source" && Number.isFinite(row.totalAudioEnergy)) mic = row.totalAudioEnergy;
    }
    return { received, sent, mic, remote };
}

export function networkReady(pc) {
    return pc.connectionState ? pc.connectionState === "connected" :
        ["connected", "completed"].includes(pc.iceConnectionState);
}

export function audioStatus(pc, counters, elapsed, stalled, micTrack) {
    const ready = networkReady(pc);
    if (!ready) return elapsed < 8000 ? "Connecting audio…" : "Reconnecting…";
    if (micTrack?.readyState === "ended" || micTrack?.muted) return "Microphone unavailable";
    if (counters && !counters.sent && elapsed >= 6000) return "No outgoing audio";
    if (stalled || (counters && !counters.received && elapsed >= 6000)) return "No incoming audio";
    if (counters && !counters.received) return "Waiting for audio…";
    return "Connected";
}

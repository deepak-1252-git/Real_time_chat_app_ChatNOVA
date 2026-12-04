import socket from "../socket";

export async function fetchCallIce(peer) {
    const message = "Could not get the call network settings. Check your connection and try again.";
    if (!socket.connected) throw new Error(message);
    let result;
    try {
        result = await socket.timeout(8000).emitWithAck("call:ice-config", { peer });
    } catch { throw new Error(message); }
    if (!result?.ok || !Array.isArray(result.configuration?.iceServers)) throw new Error(message);
    return result;
}

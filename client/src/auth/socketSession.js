import { getAccess, remoteSignOutHandler } from "./webSession";

export function bindSocketSession(socket) {
    const onRevoked = remoteSignOutHandler();
    let mounted = true;
    let retryTimer;
    let failures = 0;

    socket.auth = async (callback) => {
        try {
            const entry = await getAccess();
            if (mounted) callback({ token: entry?.token });
        } catch {
            if (mounted) callback({});
        }
    };

    async function reconnect() {
        clearTimeout(retryTimer);
        try {
            const entry = await getAccess(true);
            if (mounted && entry && !socket.connected) socket.connect();
        } catch {
            if (mounted) scheduleRetry();
        }
    }

    function scheduleRetry() {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(reconnect, Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)));
    }

    function onDisconnect(reason) {
        if (reason === "io server disconnect") scheduleRetry();
    }
    function onError() {
        // Transport reconnection is already handled by Socket.IO.
        if (!socket.active) scheduleRetry();
    }
    async function renew() {
        try {
            const entry = await getAccess(true);
            if (mounted && socket.connected && entry) socket.emit("renewSession", entry.token);
        } catch {
            // If the network remains unavailable the socket deadline triggers reconnection.
        }
    }
    function onConnect() { clearTimeout(retryTimer); failures = 0; }

    socket.on("sessionRevoked", onRevoked);
    socket.on("connect", onConnect);
    socket.on("connect_error", onError);
    socket.on("disconnect", onDisconnect);
    socket.on("sessionRenewalDue", renew);
    return () => {
        mounted = false;
        clearTimeout(retryTimer);
        socket.off("sessionRevoked", onRevoked);
        socket.off("connect", onConnect);
        socket.off("connect_error", onError);
        socket.off("disconnect", onDisconnect);
        socket.off("sessionRenewalDue", renew);
    };
}

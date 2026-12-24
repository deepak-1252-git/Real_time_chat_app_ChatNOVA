// Only retry a device whose owner has already opted in. An OS permission
// alone does not opt another signed-in account into push.
export function retryPush(state, optedIn) {
    return optedIn && ["blocked", "failed", "server"].includes(state);
}

export function destination(data, owner) {
    if (!owner || !data || data.account !== owner) return null;
    const { screen, target } = data;
    const valid = typeof target === "string" && /^[a-f0-9]{24}$/.test(target);
    if (screen === "inbox" && valid) return ["/chat", { state: { chatPeer: target } }];
    if (screen === "group" && valid) return ["/chat?group=" + target];
    if (screen === "requests") return ["/chat", { state: { requests: true } }];
    if (screen === "activity") return ["/chat?view=activity"];
    return ["/chat"];
}

export function matchingDecision(item, id, owner, media, now = Date.now()) {
    if (!id || !owner || item?.id !== id || item.account !== owner || item.media !== media ||
        !Number.isFinite(item.expiresAt) || item.expiresAt <= now) return null;
    return ["accept", "decline"].includes(item.choice) ? item.choice : null;
}

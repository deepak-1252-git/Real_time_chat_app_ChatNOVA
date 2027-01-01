export const stickerIds = [
    "wave", "love", "laugh", "sleep", "party", "cry", "yes", "wow", "cool",
    "fox-kiss", "fox-shy", "fox-pizza", "fox-grumpy", "fox-facepalm", "fox-please", "fox-boba", "fox-flowers", "fox-cozy"
];
export const messageId = row => row?._id || row?.id;

export function dragIntent(dx, dy, mic = false) {
    if (mic && dy <= -58 && -dy > Math.abs(dx)) return "lock";
    if (mic && dx <= -72 && -dx > Math.abs(dy)) return "cancel";
    if (!mic && dx >= 60 && dx > 1.6 * Math.abs(dy)) return "reply";
    return "";
}
export function quoteText(row) {
    if (!row) return "View original message";
    if (row.stickerId) return "Sticker · " + row.stickerId;
    if (row.photo) return (row.message ?? row.text) === "Sticker" ? "Sticker" : "Photo";
    if (row.voiceMs) return "Voice note";
    return (row.message ?? row.text ?? "").replace(/\s+/g, " ").slice(0, 96);
}

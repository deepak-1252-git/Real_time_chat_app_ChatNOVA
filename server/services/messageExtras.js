const { chatLifetime } = require("../config/chatRetention");
const Message = require("../models/Message");
const Text = require("../models/GroupText");
const { visibleTexts } = require("./groupAccess");

const stickers = new Set([
    "wave", "love", "laugh", "sleep", "party", "cry", "yes", "wow", "cool",
    "fox-kiss", "fox-shy", "fox-pizza", "fox-grumpy", "fox-facepalm", "fox-please", "fox-boba", "fox-flowers", "fox-cozy"
]);
const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
function extras(input = {}) {
    const { stickerId, replyTo } = input;
    if ((stickerId !== undefined && !stickers.has(stickerId)) ||
        (replyTo !== undefined && !validId(replyTo))) return null;
    return { ...(stickerId && { stickerId }), ...(replyTo && { replyTo }) };
}

async function directTarget(sender, receiver, id) {
    if (id === undefined) return true;
    return validId(id) && !!await Message.exists({ _id: id, deleted: { $ne: true },
        createdAt: { $gt: new Date(Date.now() - chatLifetime) },
        $or: [{ sender, receiver }, { sender: receiver, receiver: sender }] });
}
async function groupTarget(group, sender, seat, id) {
    if (id === undefined) return true;
    if (!validId(id)) return false;
    const scope = await visibleTexts(group, sender);
    return scope && String(scope.access.seat) === seat && !!await Text.exists({ ...scope.filter, _id: id });
}
// A member who joined later may see the reply without seeing its parent.
// Never copy or broadcast a quote's text. The viewer resolves permitted IDs.
async function visibleParents(page, filter) {
    const ids = page.map(row => row.replyTo).filter(Boolean);
    if (!ids.length) return new Set();
    const targets = await Text.distinct("_id", { ...filter, _id: { $in: ids } });
    return new Set(targets.map(String));
}
const sameExtras = (a, b) => a.stickerId === b.stickerId && String(a.replyTo || "") === String(b.replyTo || "");
module.exports = { extras, directTarget, groupTarget, visibleParents, sameExtras };

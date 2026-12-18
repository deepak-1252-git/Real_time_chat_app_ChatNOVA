const User = require("../models/userModel");
const Connection = require("../models/Connection");
const { PUBLIC } = require("./postAccess");
const Mute = require("../models/NotificationMute");

// Match complete account handles, excluding email addresses and URL path segments.
const handle = /(?<![\p{L}\p{M}\p{N}_@.+%/-])@([A-Za-z0-9_]{3,20})(?![\p{L}\p{M}\p{N}_@])/gu;

async function mentionRecipients(text, sender, post) {
    const names = [...new Set(Array.from(text.matchAll(handle), match => match[1]))];
    if (!names.length) return [];
    const owner = post.author;
    const accounts = await User.distinct("_id", { username: { $in: names }, _id: { $ne: sender } });
    if (!accounts.length) return [];
    const actors = [...new Set([String(sender), String(owner)])];
    const pairKeys = accounts.flatMap(id => actors.map(actor => Connection.makePairKey(id, actor)));
    const [blocks, mutes] = await Promise.all([
        Connection.distinct("pairKey", { pairKey: { $in: pairKeys }, status: "blocked" }),
        Mute.distinct("recipient", { recipient: { $in: accounts }, actor: { $in: actors } })
    ]);
    const blocked = new Set(blocks), muted = new Set(mutes.map(String));
    return accounts.filter(id => (post.audience === PUBLIC || String(id) === String(owner)) && !muted.has(String(id)) &&
        actors.every(actor => !blocked.has(Connection.makePairKey(actor, id))));
}

module.exports = { mentionRecipients };

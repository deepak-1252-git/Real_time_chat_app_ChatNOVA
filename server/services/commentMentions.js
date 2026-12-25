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
    return eligible(accounts, sender, post, owner);
}

async function eligible(accounts, sender, post, owner) {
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

async function suggestions(q, sender, post) {
    // Case-sensitive indexed prefix, bounded before checking blocks and mutes.
    const filter = { username: { $regex: "^" + q }, _id: { $ne: sender } };
    if (post.audience !== PUBLIC) filter._id.$in = [post.author];
    const users = await User.find(filter).select("username").sort({ username: 1 }).limit(32).lean();
    const ids = await eligible(users.map(u => u._id), sender, post, post.author);
    const allowed = new Set(ids.map(String));
    return users.filter(u => allowed.has(String(u._id)) && /^[A-Za-z0-9_]{3,20}$/.test(u.username))
        .slice(0, 6).map(u => u.username);
}
module.exports = { mentionRecipients, suggestions };

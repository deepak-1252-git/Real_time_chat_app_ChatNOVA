const { chatLifetime } = require("../config/chatRetention");
const assets = require("./mediaAssets");

function messageIds(body) {
    const ids = body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
        !ids.every(id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id))) return null;
    return [...new Set(ids)];
}

// Retain only routing, rate-limit and retry metadata until the original TTL.
// This lets older clients resync and prevents retries recreating the content.
async function erase(model, scope, ids) {
    const filter = { ...scope, _id: { $in: ids }, createdAt: { $gt: new Date(Date.now() - chatLifetime) } };
    const rows = await model.find(filter).select("_id +mediaAsset").lean();
    if (rows.length !== ids.length) return false;
    const fields = ["replyTo", "stickerId", "message", "text", "reactions", "photoData", "voiceData", "voiceMs",
        "photoDigest", "voiceDigest", "mediaDigest", "mediaAsset", "deliveredAt", "isDelivered", "isRead"];
    const unset = Object.fromEntries(fields.filter(field => model.schema.path(field)).map(field => [field, 1]));
    await model.updateMany({ ...filter, deleted: { $ne: true } }, { $unset: unset, $set: { deleted: true } });
    const media = rows.map(r => r.mediaAsset).filter(Boolean);
    if (media.length) await assets.enqueue({ _id: { $in: media } });
    return true;
}
module.exports = { messageIds, erase };

const { chatLifetime } = require("../config/chatRetention");
const { Types } = require("mongoose");
const { randomUUID } = require("node:crypto");
const Asset = require("../models/MediaAsset");
const Connection = require("../models/Connection");
const Message = require("../models/Message");
const Post = require("../models/Post");
const Story = require("../models/Story");
const User = require("../models/userModel");
const cloud = require("./cloudMedia");
const { validKey } = require("./chatSend");

const minute = 60000;
const id = v => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const chat = kind => kind === "photo" || kind === "voice";
const parent = (kind, group) => kind === "icon" ? require("../models/PrivateGroup") : group ? require("../models/GroupText") : kind === "post" ? Post : kind === "story" ? Story : Message;
const missing = () => cloud.error(404, "Media unavailable.");
const conflict = () => cloud.error(409, "This upload has changed or expired. Start a new upload.");
const freshId = () => "chatnova/media/" + randomUUID();
const link = (a, b) => Connection.findOne({ status: "accepted", pairKey: Connection.makePairKey(a, b) }).select("_id").lean();

function validRequest(kind, key) {
    if (typeof key !== "string") return false;
    if (chat(kind)) return validKey(key);
    if (kind === "post" || kind === "icon") return uuid.test(key);
    if (kind !== "story" || !/^\d{13}\./.test(key) || !uuid.test(key.slice(14))) return false;
    const age = Date.now() - Number(key.slice(0, 13));
    return age >= 0 && age < 3600000;
}

async function reserve(owner, input) {
    const { kind, key, bytes, digest } = input || {};
    if (!validRequest(kind, key) || !Number.isSafeInteger(bytes) || bytes < 1 ||
        typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) throw cloud.error(400, "Invalid media request.");
    if (bytes > cloud.maxSize(kind)) throw cloud.error(413, "File exceeds the upload limit.");
    const icon = kind === "icon";
    if (icon && (!id(input.group) || bytes > 65536)) throw cloud.error(400, "Invalid group icon.");
    const group = (chat(kind) || icon) && input.group;
    let membership;
    if (group) {
        if (!id(group) || input.peer) throw missing();
        const access = await require("./groupAccess").membership(group, owner);
        if (!access || (icon && String(access.group.owner) !== owner) || String(access.seat) !== input.membership) throw missing();
        membership = access.seat;
    }
    const peer = chat(kind) && id(input.peer) ? input.peer.toLowerCase() : null;
    if (chat(kind) && !group && (!peer || peer === owner)) throw missing();
    const connection = peer && await link(owner, peer);
    if (peer && !connection) throw missing();
    if (cloud.legacyWrites()) return { action: "legacy" };
    if (!cloud.configured() || ![undefined, "cloudinary"].includes(process.env.MEDIA_STORAGE)) throw cloud.unavailable();
    const match = { owner, kind, key };
    const prior = () => Asset.findOne(match).lean();
    function respond(asset) {
        if (String(asset.group || "") !== (group || "") || String(asset.membership || "") !== String(membership || "") ||
            asset.bytes !== bytes || asset.digest !== digest || String(asset.peer || "") !== (peer || "") ||
            String(asset.connection || "") !== String(connection?._id || "") || asset.state === "deleting") throw conflict();
        if (asset.state === "live") return { action: "confirmed", assetId: asset._id };
        if (Date.now() - asset.issuedAt >= 15 * minute) throw conflict();
        return cloud.ticket(asset);
    }
    const old = await prior();
    if (old) return respond(old);
    const hour = Math.floor(Date.now() / 3600000);
    const used = icon ? [] : group ? await parent(kind, group).distinct("mediaSlot", { sender: owner, mediaKind: kind, mediaHour: hour }) :
        await parent(kind).distinct(peer ? kind + "Slot" : "slot", peer ?
        { sender: owner, [kind + "Hour"]: hour, [kind]: true } : { author: owner, hour });
    const occupied = new Set([...used, ...await Asset.distinct("slot", { owner, kind, hour })]);
    const expires = new Date(Date.now() + 20 * minute);
    for (let slot = 0; slot < (chat(kind) ? 12 : 6); slot++) {
        if (occupied.has(slot)) continue;
        try {
            const asset = await Asset.create({ ...match, bytes, digest, peer, ...(group && { group, membership }), connection: connection?._id, hour, slot,
                publicId: freshId(), refId: icon ? group : new Types.ObjectId(), issuedAt: new Date(), deleteAfter: expires, nextCheck: expires });
            return respond(asset);
        } catch (err) {
            if (err.code !== 11000) throw err;
            const existing = await prior();
            if (existing) return respond(existing);
        }
    }
    throw cloud.error(429, "Hourly media limit reached. Try again next hour.");
}

async function pending(owner, kind, key, assetId, peer, group, membership) {
    if (!id(assetId)) throw missing();
    const asset = await Asset.findOne({ _id: assetId, owner, kind, key, state: { $ne: "deleting" } }).lean();
    if (!asset || String(asset.group || "") !== (group || "") ||
        String(asset.membership || "") !== (membership || "") || String(asset.peer || "") !== (peer || "")) throw missing();
    if (asset.state === "pending" && Date.now() - asset.issuedAt > 15 * minute) throw conflict();
    if (peer && String((await link(owner, peer))?._id) !== String(asset.connection)) throw missing();
    return asset;
}

async function verify(asset, options) {
    if (asset.state !== "pending") throw conflict();
    try {
        const meta = await cloud.verify(asset, options);
        if (!await Asset.exists({ _id: asset._id, state: "pending", deleteAfter: { $gt: new Date() } }) ||
            !await User.exists({ _id: asset.owner })) throw missing();
        if (asset.peer && String((await link(asset.owner, asset.peer))?._id) !== String(asset.connection)) throw missing();
        return { _id: asset.refId, mediaAsset: asset._id, ...meta };
    } catch (err) {
        if (err.mediaStatus) throw err;
        throw cloud.unavailable();
    }
}

function expiry(kind, row) {
    if (kind === "post" || kind === "icon") return null;
    return kind === "story" ? row.expiresAt : new Date(+row.createdAt + chatLifetime);
}

async function activate(asset, row) {
    if (!asset) return;
    const deleteAfter = expiry(asset.kind, row);
    const result = await Asset.updateOne({ _id: asset._id, refId: row._id, state: { $in: ["pending", "live"] } },
        { $set: { state: "live", deleteAfter, nextCheck: new Date(Date.now() + 10 * minute) } });
    if (!result.matchedCount) throw missing();
}

// The caller obtains row through its normal post/story/DM authorization policy.
async function read(row, kind) {
    if (!row) return null;
    const field = chat(kind) ? kind + "Data" : "photo";
    if (!row.mediaAsset) return row[field] || null;
    const asset = await Asset.findOne({ _id: row.mediaAsset, kind, refId: row._id, owner: row.author || row.sender || row.owner,
        state: { $ne: "deleting" } }).lean();
    if (!asset || (asset.deleteAfter && +asset.deleteAfter <= Date.now())) return null;
    try {
        const bytes = await cloud.download(asset);
        return asset.deleteAfter && +asset.deleteAfter <= Date.now() ? null : bytes;
    } catch { throw cloud.unavailable(); }
}

async function enqueue(filter) {
    const now = new Date();
    await Asset.updateMany(filter, { $set: { state: "deleting", deleteAfter: now, nextCheck: now },
        $unset: { lease: 1, leaseUntil: 1 } });
}

function handle(err, res) {
    if (!err.mediaStatus) return false;
    res.status(err.mediaStatus).json({ message: err.message });
    return true;
}
module.exports = { reserve, pending, verify, activate, read, enqueue, handle, parent, expiry, freshId };

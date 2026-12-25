const { randomUUID } = require("node:crypto");
const Asset = require("../models/MediaAsset");
const media = require("./mediaAssets");
const cloud = require("./cloudMedia");
const minute = 60000;
const interval = 10 * minute;

async function reconcile(asset, now) {
    const filter = { _id: asset._id, lease: asset.lease };
    const release = changes => Asset.updateOne(filter, { $set: changes, $unset: { lease: 1, leaseUntil: 1 } });
    try {
        // Recover if the process died between the parent insert and activation.
        const row = asset.state === "deleting" ? null : await media.parent(asset.kind, asset.group)
            .findOne({ _id: asset.refId, mediaAsset: asset._id, deleted: { $ne: true } }).select("createdAt expiresAt").lean();
        const expiry = row && media.expiry(asset.kind, row);
        const replayUntil = +asset.issuedAt + 70 * minute;
        const primary = cloud.resource(asset.kind);
        const sweep = asset.direct && now >= replayUntil;
        const keep = row && (!expiry || +expiry > now);
        // Remove the original first even if a secondary namespace is unavailable.
        if (!keep) await cloud.destroy(asset);
        // resource_type isn't signed. Sweep alternate namespaces once after the signature window.
        if (sweep) {
            for (const type of ["image", "video", "raw"]) {
                if (type !== primary) await cloud.destroy(asset, type);
            }
        }
        if (keep) {
            await release({ state: "live", direct: asset.direct && !sweep, attempts: 0,
                deleteAfter: expiry, nextCheck: new Date(Math.min(now + interval, +expiry || Infinity)) });
            return "kept";
        }
        // Destroy immediately even on an early delete. Keep a tombstone for a late signed upload.
        if (asset.direct && now < replayUntil) {
            await release({ state: "deleting", nextCheck: new Date(replayUntil), attempts: 0 });
        } else await Asset.deleteOne(filter);
        return "removed";
    } catch {
        const attempts = asset.attempts + 1;
        await release({ attempts, nextCheck: new Date(now + Math.min(60, 2 ** Math.min(attempts, 6)) * minute) });
        return "retry";
    }
}

// Check parent links in batches. A missing, expired or inconsistent link gets
// rechecked individually under a lease before any destructive call.
async function audit(rows, now) {
    const valid = new Map();
    await Promise.all(["post", "story", "photo", "voice", "group", "icon"].map(async kind => {
        const ids = rows.filter(r => (r.group && r.kind !== "icon" ? "group" : r.kind) === kind).map(r => r.refId);
        if (!ids.length) return;
        const records = await media.parent(kind, kind === "group").find({ _id: { $in: ids }, deleted: { $ne: true } })
            .select("_id +mediaAsset createdAt expiresAt").lean();
        for (const row of records) valid.set(String(row.mediaAsset), row);
    }));
    const keep = [], work = [];
    for (const asset of rows) {
        const row = valid.get(String(asset._id));
        const expiry = row && media.expiry(asset.kind, row);
        if (!row || String(row._id) !== String(asset.refId) || (expiry && +expiry <= now) ||
            (asset.direct && now >= +asset.issuedAt + 70 * minute)) {
            work.push(asset);
            continue;
        }
        keep.push({ updateOne: {
            filter: { _id: asset._id, state: "live", nextCheck: asset.nextCheck, lease: asset.lease ?? null },
            update: { $set: { deleteAfter: expiry, nextCheck: new Date(Math.min(now + interval, +expiry || Infinity)) } }
        } });
    }
    if (keep.length) await Asset.bulkWrite(keep, { ordered: false });
    return work;
}

async function run() {
    if (!cloud.configured()) throw cloud.unavailable();
    const stats = { kept: 0, removed: 0, retry: 0 };
    const now = Date.now();
    const due = new Date(now);
    // Expired live media, explicit deletions and unfinished uploads precede
    // routine audits. Multiple workers may scan the same candidates safely.
    const lanes = [
        { state: "live", deleteAfter: { $type: "date", $lte: due } },
        { state: "deleting" }, { state: "pending" }, { state: "live" }
    ];
    for (const lane of lanes) {
        let cursor;
        while (Date.now() - now < 45000) {
            const match = { ...lane, nextCheck: { $lte: due },
                $or: [{ leaseUntil: null }, { leaseUntil: { $lte: due } }] };
            if (cursor) match.$and = [{ $or: [{ nextCheck: { $gt: cursor.nextCheck } },
                { nextCheck: cursor.nextCheck, _id: { $gt: cursor._id } }] }];
            const rows = await Asset.find(match).sort({ nextCheck: 1, _id: 1 }).limit(128).lean();
            if (!rows.length) break;
            cursor = rows.at(-1);
            const work = lane.state === "live" ? await audit(rows, now) : rows;
            stats.kept += rows.length - work.length;
            for (let i = 0; i < work.length; i += 4) {
                if (Date.now() - now >= 45000) return { ...stats, remaining: true };
                await Promise.all(work.slice(i, i + 4).map(async row => {
                    const asset = await Asset.findOneAndUpdate({ _id: row._id, state: row.state, nextCheck: row.nextCheck,
                        $or: [{ leaseUntil: null }, { leaseUntil: { $lte: due } }] },
                    { $set: { lease: randomUUID(), leaseUntil: new Date(Date.now() + 3 * minute) } },
                    { returnDocument: "after" }).lean();
                    if (asset) stats[await reconcile(asset, now)]++;
                }));
            }
            if (rows.length < 128) break;
        }
    }
    return stats;
}

let running;
function cleanup() {
    if (!running) running = run().finally(() => { running = null; });
    return running;
}
function start() {
    if (!cloud.configured()) return;
    const tick = () => cleanup().then(result => {
        if (result.remaining) console.warn("Media cleanup backlog remains. Check worker capacity.");
        if (result.retry) console.warn("Media cleanup scheduled retries:", result.retry);
    }).catch(() => console.error("Media cleanup failed. Check database and Cloudinary connectivity."));
    tick();
    setInterval(tick, interval).unref();
}
module.exports = { cleanup, start };

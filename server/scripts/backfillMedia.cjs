if (require.main === module) require("dotenv").config({ quiet: true });
// Dry run unless --apply is supplied. Uses the same DB and Cloudinary account as the API.
const mongoose = require("mongoose");
const Post = require("../models/Post");
const Asset = require("../models/MediaAsset");
const assets = require("../services/mediaAssets");
const cloud = require("../services/cloudMedia");
const { randomUUID } = require("node:crypto");

async function migrate(row) {
    const bytes = row.photo;
    const expires = new Date(Date.now() + 20 * 60000);
    const asset = await Asset.create({ owner: row.author, kind: "post", key: "backfill/" + randomUUID(),
        publicId: assets.freshId(), refId: row._id, issuedAt: new Date(), bytes: bytes.length,
        digest: cloud.digest(bytes), direct: false, deleteAfter: expires, nextCheck: expires });
    // Any interrupted job leaves a tracked reservation. Cleanup checks the parent
    // before destroying it, including when MongoDB's write response was lost.
    await cloud.uploadBackfill(asset, bytes);
    await assets.verify(asset);
    const result = await Post.updateOne({ _id: row._id, author: row.author, deleted: false,
        mediaAsset: null, photo: bytes }, { $set: { mediaAsset: asset._id }, $unset: { photo: 1 } }, { timestamps: false });
    if (!result.modifiedCount) {
        await assets.enqueue({ _id: asset._id });
        return false;
    }
    await assets.activate(asset, row);
    return true;
}

async function backfill({ apply = false, limit = 25, after } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
        (after && !/^[a-f\d]{24}$/i.test(after))) throw Error("Invalid batch options");
    if (apply && !cloud.configured()) throw cloud.unavailable();
    const filter = { deleted: false, mediaAsset: null, photo: { $type: "binData" },
        ...(after && { _id: { $gt: after } }) };
    const stats = { apply, scanned: 0, migrated: 0, failed: 0 };
    const cursor = Post.find(filter).sort({ _id: 1 }).select(apply ? "author photo" : "_id").limit(limit).cursor({ batchSize: 1 });
    for await (const row of cursor) {
        stats.scanned++;
        stats.last = String(row._id);
        if (!apply) continue;
        try { if (await migrate(row)) stats.migrated++; }
        catch {
            console.error("Verification or write failed for post", stats.last);
            stats.failed++;
        }
    }
    return stats;
}

if (require.main === module) {
    async function main() {
        const args = process.argv.slice(2);
        if (args.some(arg => !/^(--apply|--limit=\d+|--after=[a-f0-9]{24})$/i.test(arg))) throw Error();
        const option = name => args.find(arg => arg.startsWith("--" + name + "="))?.split("=")[1];
        await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
        const result = await backfill({ apply: args.includes("--apply"), limit: Number(option("limit") ?? 25), after: option("after") });
        console.log(result);
        if (result.failed) process.exitCode = 1;
    }
    main().catch(() => {
        console.error("Backfill stopped. Check --limit=1..100, --after=<id>, MONGO_URI and Cloudinary configuration.");
        process.exitCode = 1;
    }).finally(() => mongoose.disconnect());
}
module.exports = backfill;

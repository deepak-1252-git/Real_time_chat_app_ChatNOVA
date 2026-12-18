// Run from server/ after the new API has created its indexes.
// Uses only newly generated sample assets. A failed deletion stays in the queue.
if (require.main === module) require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const sharp = require("sharp");
const cloud = require("../services/cloudMedia");
const sdk = require("../config/cloudinary");
const Asset = require("../models/MediaAsset");
const { freshId, enqueue } = require("../services/mediaAssets");

async function sample(kind, bytes) {
    const later = new Date(Date.now() + 20 * 60000);
    const asset = await Asset.create({
        owner: new mongoose.Types.ObjectId(), kind, key: "smoke/" + randomUUID(),
        refId: new mongoose.Types.ObjectId(), publicId: freshId(), direct: false,
        issuedAt: new Date(), deleteAfter: later, nextCheck: later,
        digest: cloud.digest(bytes), bytes: bytes.length
    });
    let stage = "upload";
    try {
        const { fields, url } = cloud.ticket(asset);
        const body = new FormData();
        for (const [name, value] of Object.entries(fields)) body.set(name, value);
        const audio = kind === "voice";
        body.set("file", new Blob([bytes], { type: audio ? "audio/wav" : "image/jpeg" }), audio ? "sample.wav" : "sample.jpg");
        const response = await fetch(url, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(30000) });
        if (!response.ok || (await response.json()).public_id !== asset.publicId) throw Error();
        stage = "metadata or original download";
        await cloud.verify(asset);
        stage = "destroy";
        await cloud.destroy(asset);
        stage = "deletion verification";
        try {
            await sdk.api.resource(asset.publicId, { type: "authenticated", resource_type: cloud.resource(kind), timeout: 15000 });
            throw Error();
        } catch (err) {
            if (err.http_code !== 404 && err.error?.http_code !== 404) throw err;
        }
        await Asset.deleteOne({ _id: asset._id });
    } catch {
        // A timeout during upload can race a late arrival. Keep this ID for recheck.
        if (stage === "upload") await Asset.updateOne({ _id: asset._id }, { $set: { direct: true } });
        await enqueue({ _id: asset._id });
        throw Error(kind + " failed at " + stage + ". Cleanup queued for " + asset.publicId);
    }
}

async function check() {
    await sample("photo", await sharp({ create: { width: 120, height: 90, channels: 3, background: "#14765b" } }).jpeg().toBuffer());
    await sample("voice", require("../checks/fixtures/voice.cjs")());
}

if (require.main === module) {
    async function main() {
        if (process.argv[2] !== "--live") {
            console.log("Dry run. Pass --live to upload, verify and delete one sample JPEG and one WAV.");
            return;
        }
        if (!cloud.configured() || !process.env.MONGO_URI) throw Error("Missing server configuration.");
        await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
        await check();
        console.log("PASS. Both samples uploaded, verified, destroyed and returned 404.");
    }
    main().catch(err => {
        console.error(err.message?.includes("Cleanup queued for chatnova/media/") ? err.message :
            "Smoke test failed. Check MongoDB, Cloudinary credentials and the media cleanup queue.");
        process.exitCode = 1;
    }).finally(() => mongoose.disconnect());
}
module.exports = check;

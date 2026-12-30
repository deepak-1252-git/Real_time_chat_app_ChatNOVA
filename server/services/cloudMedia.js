const cloud = require("../config/cloudinary");
const { createHash } = require("node:crypto");
const sharp = require("sharp");
const { prepareVoice, maxBytes } = require("./voiceNote");

const maxImage = 10_000_000;
const maxPixels = 25_000_000;
const maxSize = kind => kind === "voice" ? maxBytes : maxImage;
const resource = kind => kind === "voice" ? "video" : "image";
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const error = (status, message) => Object.assign(new Error(message), { mediaStatus: status });
const invalid = () => error(422, "The uploaded file could not be verified. Choose another file.");
const unavailable = () => error(503, "Media service unavailable. Please retry shortly.");
const legacyWrites = () => process.env.MEDIA_STORAGE === "mongo";
function configured() {
    const { cloud_name, api_secret, api_key } = cloud.config();
    return Boolean(cloud_name && api_key && api_secret && /^[a-z0-9_-]+$/i.test(cloud_name));
}
function ticket(asset) {
    const { cloud_name, api_key, api_secret } = cloud.config();
    const fields = {
        timestamp: Math.floor(+asset.issuedAt / 1000), type: "authenticated",
        public_id: asset.publicId, overwrite: "false",
        allowed_formats: asset.kind === "voice" ? "wav" : asset.kind === "photo" ? "jpg,jpeg,png" : "jpg,jpeg",
        context: "reservation=" + asset._id
    };
    return { assetId: asset._id, action: "upload",
        url: "https://api.cloudinary.com/v1_1/" + cloud_name + "/" + resource(asset.kind) + "/upload",
        fields: { ...fields, api_key, signature: cloud.utils.api_sign_request(fields, api_secret, "sha256") } };
}

// Fetch only a server-selected original, never a URL supplied by a browser.
// The short-lived download signature never enters a browser cache or a redirect.
async function download(asset) {
    if (!configured()) throw unavailable();
    const now = Math.floor(Date.now() / 1000);
    const expires = asset.deleteAfter ? Math.min(now + 60, Math.floor(+asset.deleteAfter / 1000)) : now + 60;
    if (expires <= now) throw error(404, "Media unavailable.");
    const url = cloud.utils.private_download_url(asset.publicId, undefined, {
        resource_type: resource(asset.kind), type: "authenticated", secure: true, expires_at: expires
    });
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!res.ok || !res.body) {
        await res.body?.cancel();
        throw unavailable();
    }
    const chunks = [];
    let length = 0;
    for await (const part of res.body) {
        length += part.length;
        if (length > asset.bytes || length > maxSize(asset.kind)) throw invalid();
        chunks.push(part);
    }
    const bytes = Buffer.concat(chunks);
    if (length !== asset.bytes || digest(bytes) !== asset.digest) throw invalid();
    return bytes;
}

async function verify(asset, { sticker = false } = {}) {
    const png = sticker && asset.kind === "photo";
    const voice = asset.kind === "voice";
    const info = await cloud.api.resource(asset.publicId, {
        resource_type: resource(asset.kind), type: "authenticated", context: true, timeout: 15000
    });
    if (info.public_id !== asset.publicId || info.type !== "authenticated" ||
        info.resource_type !== resource(asset.kind) || info.context?.custom?.reservation !== String(asset._id) ||
        info.bytes !== asset.bytes || info.bytes > maxSize(asset.kind) ||
        !(voice ? info.format === "wav" : png ? info.format === "png" : ["jpg", "jpeg"].includes(info.format))) throw invalid();
    if (png && (info.width > 512 || info.height > 512)) throw invalid();
    if (!voice && (!(info.width > 0 && info.height > 0) || info.width * info.height > maxPixels)) throw invalid();
    if (asset.kind === "icon" && (info.width !== info.height || info.width > 384)) {
        throw error(422, "Choose a square group icon up to 384 pixels.");
    }
    if (asset.kind === "story" && info.width * 16 !== info.height * 9) {
        throw error(422, "Crop the story photo to 9:16.");
    }
    // Legacy posts migrated by the backfill job retain their original dimensions.
    if (asset.kind === "post" && asset.direct !== false && info.width * 5 !== info.height * 4) {
        throw error(422, "Crop the post photo to 4:5.");
    }
    const bytes = await download(asset);
    try {
        if (voice) return { voiceMs: prepareVoice(bytes).voiceMs };
        const image = sharp(bytes, { limitInputPixels: maxPixels, failOn: "warning" });
        const m = await image.metadata();
        if (m.format !== (png ? "png" : "jpeg") || m.width !== info.width || m.height !== info.height ||
            m.exif || m.xmp || (m.pages || 1) > 1) throw invalid();
        await image.resize(32, 32, { fit: "inside" }).toBuffer();
        return {};
    } catch { throw invalid(); }
}

async function destroy(asset, type = resource(asset.kind)) {
    const reply = await cloud.uploader.destroy(asset.publicId, {
        type: "authenticated", resource_type: type, invalidate: true, timeout: 12000
    });
    if (!["ok", "not found"].includes(reply?.result)) throw unavailable();
}

function uploadBackfill(asset, bytes) {
    return new Promise((resolve, reject) => {
        const stream = cloud.uploader.upload_stream({
            public_id: asset.publicId, type: "authenticated", resource_type: "image", overwrite: false,
            context: { reservation: String(asset._id) }, timeout: 30000
        }, (err, result) => err ? reject(err) : resolve(result));
        stream.on("error", reject);
        stream.end(bytes);
    });
}

module.exports = { digest, configured, ticket, verify, download, destroy, uploadBackfill,
    resource, legacyWrites, maxImage, maxPixels, maxSize, error, unavailable };

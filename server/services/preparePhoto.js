const sharp = require("sharp");

async function preparePhoto(bytes, type, { story = false, post = false, sticker = false } = {}) {
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    if (!(jpeg && type === "image/jpeg" || png && type === "image/png")) throw Error();
    const input = sharp(bytes, { limitInputPixels: 25_000_000, failOn: "warning" });
    const meta = await input.metadata();
    if ((meta.pages || 1) > 1 || !["jpeg", "png"].includes(meta.format)) throw Error();
    if (sticker) {
        return input.rotate().resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
            .png().toBuffer();
    }
    if (story || post) {
        const rotated = meta.orientation >= 5 && meta.orientation <= 8;
        const [w, h] = rotated ? [meta.height, meta.width] : [meta.width, meta.height];
        if (story ? w * 16 !== h * 9 : w * 5 !== h * 4) throw Error();
    }
    // A multiple of five keeps large 4:5 crops exact after resizing.
    const limit = story ? 1920 : post ? 2045 : 2048; // 1080 × 1920 for portrait stories
    const output = await input.rotate().resize({ width: limit, height: limit, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: story ? 80 : post ? 90 : 78 }).toBuffer();
    if (output.length > 10_000_000) throw Error();
    return output;
}

module.exports = preparePhoto;

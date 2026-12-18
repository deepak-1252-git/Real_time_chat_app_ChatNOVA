const sharp = require("sharp");

async function preparePhoto(bytes, type, { story = false } = {}) {
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    if (!(jpeg && type === "image/jpeg" || png && type === "image/png")) throw Error();
    const input = sharp(bytes, { limitInputPixels: 25_000_000, failOn: "warning" });
    const meta = await input.metadata();
    if ((meta.pages || 1) > 1 || !["jpeg", "png"].includes(meta.format)) throw Error();
    if (story) {
        const rotated = meta.orientation >= 5 && meta.orientation <= 8;
        const [w, h] = rotated ? [meta.height, meta.width] : [meta.width, meta.height];
        if (w * 16 !== h * 9) throw Error();
    }
    const output = await input.rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: 78 }).toBuffer();
    if (output.length > 10_000_000) throw Error();
    return output;
}

module.exports = preparePhoto;

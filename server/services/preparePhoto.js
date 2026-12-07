const sharp = require("sharp");

async function preparePhoto(bytes, type) {
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    if (!(jpeg && type === "image/jpeg" || png && type === "image/png")) throw Error();
    const input = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
    const meta = await input.metadata();
    if ((meta.pages || 1) > 1 || !["jpeg", "png"].includes(meta.format)) throw Error();
    const output = await input.rotate().resize({ width: 960, height: 960, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: 78 }).toBuffer();
    if (output.length > 512 * 1024) throw Error();
    return output;
}

module.exports = preparePhoto;

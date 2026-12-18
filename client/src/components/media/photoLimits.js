// Inspect dimensions before decoding: a small compressed image can need a large bitmap.
export function checkDimensions(buffer) {
    const view = new DataView(buffer);
    let width, height;
    if (view.byteLength >= 24 && view.getUint32(0) === 0x89504e47 &&
        view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
        width = view.getUint32(16);
        height = view.getUint32(20);
    } else if (view.byteLength >= 4 && view.getUint16(0) === 0xffd8) {
        let offset = 2;
        while (offset + 4 <= view.byteLength && view.getUint8(offset) === 0xff) {
            while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
            if (offset + 3 > view.byteLength) break;
            const marker = view.getUint8(offset++);
            const length = view.getUint16(offset);
            if (length < 2 || offset + length > view.byteLength || marker === 0xda) break;
            if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
                height = view.getUint16(offset + 3);
                width = view.getUint16(offset + 5);
                break;
            }
            offset += length;
        }
    }
    if (!width || !height) throw Object.assign(new Error("Choose a valid JPEG or PNG."), { status: 422 });
    if (width * height > 25_000_000) throw Object.assign(new Error("Choose a photo up to 25 megapixels."), { status: 422 });
}

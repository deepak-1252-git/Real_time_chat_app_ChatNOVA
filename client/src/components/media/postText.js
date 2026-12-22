// Lay out both canvases in the same 800 × 1000 coordinate system. Resizing the
// preview or exporting at full resolution must never change the line breaks.
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;
const graphemes = word => segmenter ? Array.from(segmenter.segment(word), part => part.segment) : Array.from(word);

function wrap(ctx, text) {
    const lines = [];
    for (const paragraph of text.split(/\n+/)) {
        let line = "";
        for (const word of paragraph.trim().split(/\s+/)) {
            const next = line ? line + " " + word : word;
            if (ctx.measureText(next).width <= 680) {
                line = next;
                continue;
            }
            if (line) lines.push(line);
            line = "";
            for (const letter of graphemes(word)) {
                if (line && ctx.measureText(line + letter).width > 680) {
                    lines.push(line);
                    line = "";
                }
                line += letter;
            }
        }
        if (line) lines.push(line);
    }
    return lines;
}

export function drawPostText(ctx, width, height, { text, position, color }) {
    const value = text.trim();
    if (!value) return;
    ctx.save();
    ctx.scale(width / 800, height / 1000);
    ctx.font = "700 48px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = wrap(ctx, value);
    const boxWidth = Math.min(680, Math.max(...lines.map(line => ctx.measureText(line).width))) + 52;
    const boxHeight = lines.length * 64 + 28;
    const scale = Math.min(1, 880 / boxHeight);
    const top = (1000 - boxHeight * scale - 120) * position + 60;
    ctx.translate(400, top);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(5, 13, 11, .74)";
    ctx.beginPath();
    ctx.roundRect(-boxWidth / 2, 0, boxWidth, boxHeight, 22);
    ctx.fill();
    ctx.fillStyle = color;
    lines.forEach((line, index) => ctx.fillText(line, 0, 46 + index * 64, 680));
    ctx.restore();
}

// Use the same layout coordinates for preview and export. Keep the rotated
// bounding box inside the picture, including when the text is near an edge.
export function paintCaption(ctx, width, height, overlay) {
    const value = overlay.text.trim();
    if (!value) return;
    ctx.save();
    ctx.scale(width / 800, width / 800);
    ctx.font = "700 46px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = wrap(ctx, value);
    const w = Math.min(680, Math.max(...lines.map(line => ctx.measureText(line).width))) + 46;
    const h = lines.length * 59 + 22;
    const c = Math.abs(Math.cos(overlay.angle)), s = Math.abs(Math.sin(overlay.angle));
    const boxW = w * c + h * s, boxH = w * s + h * c;
    const stageH = 800 * height / width;
    const scale = Math.min(overlay.scale, 788 / boxW, (stageH - 12) / boxH);
    const x = Math.max(boxW * scale / 2, Math.min(800 - boxW * scale / 2, overlay.x * 800));
    const y = Math.max(boxH * scale / 2, Math.min(stageH - boxH * scale / 2, overlay.y * 800));
    ctx.translate(x, y);
    ctx.rotate(overlay.angle);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(0, 10, 8, .68)";
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 19);
    ctx.fill();
    ctx.fillStyle = overlay.color;
    lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * 59, 680));
    ctx.restore();
}

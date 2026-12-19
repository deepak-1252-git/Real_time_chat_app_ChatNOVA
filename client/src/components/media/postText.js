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

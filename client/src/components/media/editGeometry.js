import { boundedZoom, cropRect } from "./cropGeometry.js";

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function fingers(points) {
    const [a, b = a] = points;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
        distance: Math.hypot(b.x - a.x, b.y - a.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x) };
}

function factor(start, end) {
    return start.distance > 0.001 && end.distance ? end.distance / start.distance : 1;
}

// x and y are fractions of the canvas width, even on a tall portrait.
export function transformCrop(image, ratio, view, start, end) {
    const old = cropRect(image, ratio, view);
    const previous = boundedZoom(image, ratio, view.zoom);
    const zoom = boundedZoom(image, ratio, previous * factor(start, end));
    const width = old.width * previous / zoom;
    const height = width * ratio[1] / ratio[0];
    const next = cropRect(image, ratio, { zoom,
        cx: old.x + old.width * start.x - width * end.x + width / 2,
        cy: old.y + old.width * start.y - width * end.y + height / 2 });
    return { zoom, cx: next.x + next.width / 2, cy: next.y + next.height / 2 };
}

export function transformText(text, start, end, aspect) {
    const scale = clamp(text.scale * factor(start, end), .35, 2.6);
    const angle = start.distance && end.distance ? end.angle - start.angle : 0;
    const dx = (text.x - start.x) * scale / text.scale, dy = (text.y - start.y) * scale / text.scale;
    return { ...text, scale, angle: text.angle + angle,
        x: clamp(end.x + dx * Math.cos(angle) - dy * Math.sin(angle), 0, 1),
        y: clamp(end.y + dx * Math.sin(angle) + dy * Math.cos(angle), 0, aspect) };
}

export function paintStrokes(ctx, width, strokes) {
    ctx.save();
    ctx.scale(width, width);
    ctx.lineJoin = ctx.lineCap = "round";
    for (const { color, size, points } of strokes) {
        ctx.strokeStyle = color;
        ctx.lineWidth = size / 400;
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        if (points.length === 1) ctx.lineTo(points[0].x + .0001, points[0].y);
        for (const point of points) ctx.lineTo(point.x, point.y);
        ctx.stroke();
    }
    ctx.restore();
}

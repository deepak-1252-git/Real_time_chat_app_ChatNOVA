import test from "node:test";
import assert from "node:assert/strict";
import { cropRect, drawCrop, moveCrop } from "../src/components/media/cropGeometry.js";

const ratio = [9, 16];

test("fixed portrait crop starts centered, even with extreme aspect ratios", () => {
    const view = { zoom: 1 };
    assert.deepEqual(cropRect({ width: 3200, height: 1600 }, ratio, view),
        { x: 1150, y: 0, width: 900, height: 1600 });
    assert.deepEqual(cropRect({ width: 450, height: 1600 }, ratio, view),
        { x: 0, y: 400, width: 450, height: 800 });
});

test("touch and keyboard offsets stay inside the source through zoom and direction changes", () => {
    const image = { width: 3000, height: 1800 };
    let view = { zoom: 2 };
    const start = cropRect(image, ratio, view);
    view = moveCrop(image, ratio, view, -0.5, 0.25);
    let rect = cropRect(image, ratio, view);
    assert.equal(rect.x, start.x + start.width / 2);
    assert.equal(rect.y, start.y - start.height / 4);
    view = moveCrop(image, ratio, view, 50, -50);
    rect = cropRect(image, ratio, view);
    assert.equal(rect.x, 0);
    assert.equal(rect.y + rect.height, image.height);
    rect = cropRect(image, ratio, { ...view, zoom: 1 });
    assert.equal(rect.y, 0);
    assert.equal(rect.x, 0);
    assert.equal(rect.width * 16, rect.height * 9);
});

test("preview and export use identical source pixels and integer 9:16 dimensions", () => {
    const view = { zoom: 1.23, cx: 1100, cy: 1280 };
    for (const image of [{ width: 5000, height: 4000 }, { width: 117, height: 269 }, { width: 4, height: 2 }]) {
        const calls = [];
        const context = { fillRect() {}, drawImage(...args) { calls.push(args); } };
        const canvas = { getContext: () => context };
        for (const limit of [960, 1920]) {
            drawCrop(canvas, image, ratio, view, limit);
            assert.equal(canvas.width * 16, canvas.height * 9);
            assert.ok(canvas.height > 0 && canvas.height <= limit);
        }
        assert.deepEqual(calls[0].slice(0, 5), calls[1].slice(0, 5));
    }
});

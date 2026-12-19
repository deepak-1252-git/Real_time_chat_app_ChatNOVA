import test from "node:test";
import assert from "node:assert/strict";
import { drawCrop, moveCrop } from "../src/components/media/cropGeometry.js";
import { drawPostText } from "../src/components/media/postText.js";

const ratio = [4, 5];
const overlay = { text: "A day\nin the city", color: "#ffdc83", position: 0.5 };

function render(image, limit, text) {
    const calls = [];
    const context = {
        measureText: value => ({ width: Array.from(value).length * 24 })
    };
    for (const name of ["fillRect", "drawImage", "save", "restore", "scale", "translate", "beginPath", "roundRect", "fill", "fillText"]) {
        context[name] = (...args) => calls.push([name, ...args]);
    }
    const canvas = { getContext: () => context };
    const view = moveCrop(image, ratio, { zoom: 1.75 }, .3, -.2);
    drawCrop(canvas, image, ratio, view, limit, (ctx, w, h) => drawPostText(ctx, w, h, text));
    return { canvas, calls };
}

test("4:5 preview and JPEG export use the same crop and bake the same lines after the photo", () => {
    for (const image of [{ width: 5000, height: 4000 }, { width: 480, height: 1280 }, { width: 3, height: 2 }]) {
        const preview = render(image, 960, overlay);
        const exported = render(image, 1920, overlay);
        assert.deepEqual(preview.calls[1].slice(0, 6), exported.calls[1].slice(0, 6));
        assert.deepEqual(preview.calls.slice(4), exported.calls.slice(4));
        for (const { canvas, calls } of [preview, exported]) {
            assert.equal(canvas.width * 5, canvas.height * 4);
            assert.ok(canvas.width > 0 && canvas.height <= 1920);
            assert.equal(calls[1][0], "drawImage");
            assert.deepEqual(calls[3], ["scale", canvas.width / 800, canvas.height / 1000]);
            assert.deepEqual(calls.filter(([op]) => op === "fillText").map(row => row[1]), ["A day", "in the city"]);
            assert.deepEqual(calls.at(-1), ["restore"]);
        }
    }
});

test("blank text leaves the photo unchanged and a long unbroken word fits the frame", () => {
    const image = { width: 1200, height: 1600 };
    assert.deepEqual(render(image, 960, { ...overlay, text: " \n " }).calls.map(row => row[0]), ["fillRect", "drawImage"]);
    const text = "🌿".repeat(60);
    for (const position of [0, .5, 1]) {
        const { calls } = render(image, 960, { ...overlay, text, position });
        const lines = calls.filter(([op]) => op === "fillText").map(row => row[1]);
        assert.equal(lines.join(""), text);
        assert.ok(lines.every(line => Array.from(line).length * 24 <= 680));
        const top = calls.find(([op]) => op === "translate")[2];
        const height = calls.find(([op]) => op === "roundRect")[4];
        assert.equal(top, 60 + (880 - height) * position);
        assert.ok(top >= 60 && top + height <= 940);
    }
});

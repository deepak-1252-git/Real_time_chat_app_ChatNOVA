// Each preset has one recipe for CSS, canvas and older WebViews.
// Apply sepia to the inverse for Cool, then restore the original hue range.
const recipes = {
    Normal: [],
    Warm: [["sepia", .28], ["saturate", 1.32], ["brightness", 1.04]],
    Cool: [["invert", 1], ["sepia", .23], ["invert", 1], ["saturate", 1.21], ["brightness", 1.04]],
    "B&W": [["grayscale", 1], ["contrast", 1.12]],
    Vintage: [["sepia", .42], ["contrast", .87], ["saturate", .86]],
    Vivid: [["saturate", 1.52], ["contrast", 1.1], ["brightness", 1.02]],
    Fade: [["contrast", .77], ["brightness", 1.13], ["saturate", .8]],
    Sepia: [["sepia", 1]]
};
export const filterNames = Object.keys(recipes);
export function filterCSS(name) {
    if (!Object.hasOwn(recipes, name)) return "none";
    return recipes[name].map(([op, amount]) =>
        op + "(" + amount + ")").join(" ") || "none";
}

// This path only runs for a still image when CanvasRenderingContext2D.filter
// is absent. Keep the individual clamping steps and the source alpha.
export function filterPixels(pixels, name) {
    if (!Object.hasOwn(recipes, name)) return;
    for (const [op, amount] of recipes[name]) {
        const light = op === "brightness", contrast = op === "contrast";
        const gray = op === "grayscale", sepia = op === "sepia";
        const sat = gray ? 1 - amount : amount;
        for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
            if (op === "invert") {
                pixels[i] = 255 - r;
                pixels[i + 1] = 255 - g;
                pixels[i + 2] = 255 - b;
            } else if (light || contrast) {
                const offset = contrast ? 127.5 * (1 - amount) : 0;
                pixels[i] = r * amount + offset;
                pixels[i + 1] = g * amount + offset;
                pixels[i + 2] = b * amount + offset;
            } else if (sepia) {
                pixels[i] = r + amount * (-.607 * r + .769 * g + .189 * b);
                pixels[i + 1] = g + amount * (.349 * r - .314 * g + .168 * b);
                pixels[i + 2] = b + amount * (.272 * r + .534 * g - .869 * b);
            } else {
                const y = gray ? .2126 * r + .7152 * g + .0722 * b : .213 * r + .715 * g + .072 * b;
                pixels[i] = y + (r - y) * sat;
                pixels[i + 1] = y + (g - y) * sat;
                pixels[i + 2] = y + (b - y) * sat;
            }
        }
    }
}

export function drawFiltered(ctx, name, image, ...bounds) {
    const css = filterCSS(name);
    if (css === "none") { ctx.drawImage(image, ...bounds); return; }
    let supported = false;
    ctx.save();
    try {
        if ("filter" in ctx) {
            ctx.filter = css;
            supported = !!ctx.filter && ctx.filter !== "none";
        }
        ctx.drawImage(image, ...bounds);
    } finally { ctx.restore(); }
    if (!supported) {
        const data = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
        filterPixels(data.data, name);
        ctx.putImageData(data, 0, 0);
    }
}

export function thumbnail(source) {
    const width = source?.videoWidth || source?.naturalWidth || source?.width;
    const height = source?.videoHeight || source?.naturalHeight || source?.height;
    if (!width || !height) return "";
    const size = Math.min(width, height);
    const thumb = document.createElement("canvas");
    thumb.width = thumb.height = 96;
    thumb.getContext("2d").drawImage(source, (width - size) / 2, (height - size) / 2, size, size, 0, 0, 96, 96);
    return thumb.toDataURL("image/jpeg", .82);
}

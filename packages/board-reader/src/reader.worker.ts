import { type Model, parseModel } from "./cnn";
import { type Reply, type Request, rasterize, scaleCorners } from "./image";
import { recognize } from "./recognize";

let model: Model | undefined;
function workerCanvas() {
    try {
        if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined")
            return;
        const canvas = new OffscreenCanvas(1, 1);
        if (canvas.getContext("2d")) return canvas;
    } catch {
        return;
    }
}

async function read({ image, corners, weights }: Request): Promise<Reply> {
    if (!model) {
        if (!weights) return "invalidModel";
        try {
            model = parseModel(weights);
        } catch {
            return "invalidModel";
        }
    }
    if (image instanceof Blob) {
        const canvas = workerCanvas();
        if (!canvas) return "canvas";
        const decoded = await rasterize(image, canvas);
        if ("reason" in decoded) return decoded;
        image = decoded;
    }
    const { width, height, originalWidth, originalHeight } = image;
    const scaled = corners && scaleCorners(corners, width / originalWidth, height / originalHeight);
    const result = recognize(image, model, scaled);
    if (result.ok)
        result.reading.corners =
            corners ??
            scaleCorners(result.reading.corners, originalWidth / width, originalHeight / height);
    return result;
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
    try {
        self.postMessage(await read(data));
    } catch {
        self.postMessage({ ok: false, reason: "undecodable" });
    }
};

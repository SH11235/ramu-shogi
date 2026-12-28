import { accelerate, type Model, parseModel, parseRyoko } from "./cnn";
import { type Reply, type Request, rasterize, scaleCorners } from "./image";
import { type ReviewTask, recognize } from "./recognize";
import { runReview } from "./remote";

let model: Model | undefined;
const specialist = loadSpecialist(new URL("./ryoko.bin", import.meta.url), parseRyoko);
const wood = loadSpecialist(new URL("./wood.bin", import.meta.url), parseModel);
const kernel = loadKernel();
async function loadKernel() {
    try {
        const r = await fetch(new URL("./conv.wasm", import.meta.url), {
            signal: AbortSignal.timeout(800),
        });
        if (r.ok) return await WebAssembly.compile(await r.arrayBuffer());
    } catch {
        /* No SIMD support or offline. */
    }
    return undefined;
}
async function loadSpecialist(url: URL, parse: (data: ArrayBuffer) => Model) {
    try {
        const response = await fetch(url, {
            signal: AbortSignal.timeout(800),
        });
        if (response.ok) return parse(await response.arrayBuffer());
    } catch {
        // 追加の重みが取得できない環境では通常の読み取りを続ける。
    }
    return undefined;
}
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

let pending: { reading: import("./types").BoardReading; task: ReviewTask } | undefined;
async function read({ reuse, remote, image, corners, weights }: Request): Promise<Reply> {
    const cached = pending;
    pending = undefined;
    if (reuse && remote && cached) {
        await runReview(cached.reading, cached.task, true);
        return { ok: true, reading: cached.reading };
    }
    if (!model) {
        if (!weights) return "invalidModel";
        try {
            model = parseModel(weights);
            const [module, extra] = await Promise.all([kernel, wood]);
            if (module) {
                try {
                    accelerate(model, module);
                    if (extra) accelerate(extra, module);
                } catch {
                    /* Keep the TypeScript implementation on unsupported devices. */
                }
            }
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
    let task: ReviewTask | undefined;
    const result = recognize(image, model, scaled, await specialist, await wood, (t) => {
        task = t;
    });
    if (result.ok && task) {
        await runReview(result.reading, task, remote);
        if (result.reading.review === "available") pending = { reading: result.reading, task };
    }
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

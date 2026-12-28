import { accelerate, type Model, parseModel, parseRyoko } from "./cnn";
import { type Assets, type Reply, type Request, rasterize, scaleCorners } from "./image";
import { type ReviewTask, recognize } from "./recognize";
import { runReview } from "./remote";
import type { BoardReading } from "./types";

let model: Model | undefined;
let ryoko: Model | undefined;
let wood: Model | undefined;
let kernel: WebAssembly.Module | undefined;
const accelerated = new WeakSet<Model>();

function parsed(parse: (data: ArrayBuffer) => Model, data: ArrayBuffer) {
    try {
        return parse(data);
    } catch {
        return undefined;
    }
}

/** 届いたファイルを使えるようにする。`model` のほかは、読めなければ無いまま続ける。 */
async function install(assets: Partial<Assets>) {
    if (assets.model) model = parsed(parseModel, assets.model);
    if (assets.ryoko) ryoko = parsed(parseRyoko, assets.ryoko);
    if (assets.wood) wood = parsed(parseModel, assets.wood);
    try {
        if (assets.kernel) kernel = await WebAssembly.compile(assets.kernel);
        for (const layers of [model, wood]) {
            if (!kernel || !layers || accelerated.has(layers)) continue;
            accelerate(layers, kernel);
            accelerated.add(layers);
        }
    } catch {
        // SIMD の無い端末では、TypeScript の実装で読む。
    }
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

let pending: { reading: BoardReading; task: ReviewTask } | undefined;
async function read({ reuse, remote, image, corners, assets }: Request): Promise<Reply> {
    const cached = pending;
    pending = undefined;
    // `canReview` を呼ぶと、設定の無いビルドにも送る処理が残る。直接書けば、束ねるときに落ちる。
    if (import.meta.env.VITE_BOARD_REVIEW === "true" && reuse && remote && cached) {
        await runReview(cached.reading, cached.task, true);
        return { ok: true, reading: cached.reading };
    }
    if (assets) await install(assets);
    if (!model) return "invalidModel";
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
    const result = recognize(image, model, scaled, ryoko, wood, (t) => {
        task = t;
    });
    if (import.meta.env.VITE_BOARD_REVIEW === "true" && result.ok && task) {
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

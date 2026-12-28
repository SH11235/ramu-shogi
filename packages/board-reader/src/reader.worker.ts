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

/** 届いたファイルを使えるようにして、使えなかったものを返す。 */
async function install(assets: Partial<Assets>) {
    const broken: (keyof Assets)[] = [];
    async function use(name: keyof Assets, accept: (data: ArrayBuffer) => unknown) {
        const data = assets[name];
        try {
            if (data) await accept(data);
        } catch {
            broken.push(name);
        }
    }
    await use("model", (data) => {
        model = parseModel(data);
    });
    await use("ryoko", (data) => {
        ryoko = parseRyoko(data);
    });
    await use("wood", (data) => {
        wood = parseModel(data);
    });
    // SIMD の無い端末でもここで断られるが、小さいので、毎回取り直しても困らない。
    await use("kernel", async (data) => {
        kernel = await WebAssembly.compile(data);
    });
    try {
        for (const layers of [model, wood]) {
            if (!kernel || !layers || accelerated.has(layers)) continue;
            accelerate(layers, kernel);
            accelerated.add(layers);
        }
    } catch {
        // TypeScript の実装で読む。
    }
    return broken;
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
    const broken = assets ? await install(assets) : [];
    if (broken.length) self.postMessage({ broken } satisfies Reply);
    // `canReview` を呼ぶと、設定の無いビルドにも送る処理が残る。直接書けば、束ねるときに落ちる。
    if (import.meta.env.VITE_BOARD_REVIEW === "true" && reuse && remote && cached) {
        await runReview(cached.reading, cached.task, true);
        return { ok: true, reading: cached.reading };
    }
    if (!model) return { ok: false, reason: "unavailable" };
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

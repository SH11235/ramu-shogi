import { type Reply, type Request, rasterize } from "./image";
import type { BoardCorners, BoardReadResult } from "./types";

type FailureReason = Extract<BoardReadResult, { ok: false }>["reason"];

async function loadWeights() {
    const response = await fetch(new URL("./model.bin", import.meta.url));
    if (!response.ok) throw new Error("Cannot load board model");
    return response.arrayBuffer();
}

const createWorker = () =>
    new Worker(new URL("./reader.worker.ts", import.meta.url), { type: "module" });
const abortError = () => new DOMException("Board reading cancelled", "AbortError");

/** これより画素の多い画像は、展開に使うメモリが大きすぎる (1 画素 4 バイト)。端末のカメラの写真は通す。 */
const MAX_PIXELS = 64_000_000;

/** 画素を展開せずに、寸法だけで読めるかを見る。 */
function check(image: Blob): Promise<FailureReason | null> {
    const url = URL.createObjectURL(image);
    const element = new Image();
    return new Promise<FailureReason | null>((resolve) => {
        element.onload = () =>
            resolve(element.naturalWidth * element.naturalHeight > MAX_PIXELS ? "tooLarge" : null);
        element.onerror = () => resolve("undecodable");
        element.src = url;
    }).finally(() => URL.revokeObjectURL(url));
}

export function createBoardReader({
    workerFactory = createWorker,
}: {
    workerFactory?: () => Worker;
} = {}) {
    let worker: Worker | undefined;
    let weights: Promise<ArrayBuffer> | undefined;
    let cancel: (() => void) | undefined;
    let last: { image: Blob; corners?: string } | undefined;
    let disposed = false;

    function stop() {
        worker?.terminate();
        last = undefined;
        worker = undefined;
    }
    function read(
        image: Blob,
        {
            corners,
            signal,
            remote,
        }: { remote?: boolean; corners?: BoardCorners; signal?: AbortSignal } = {},
    ): Promise<BoardReadResult> {
        cancel?.();
        if (disposed || signal?.aborted) return Promise.reject(abortError());
        return new Promise((resolve, reject) => {
            function finish() {
                if (cancel !== abort) return false;
                signal?.removeEventListener("abort", abort);
                cancel = undefined;
                if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null;
                return true;
            }
            function abort() {
                if (!finish()) return;
                stop();
                reject(abortError());
            }
            function failWith(reason: FailureReason) {
                if (!finish()) return;
                stop();
                resolve({ ok: false, reason });
            }
            const fail = () => failWith("undecodable");
            cancel = abort;
            signal?.addEventListener("abort", abort, { once: true });

            async function start() {
                const unreadable = await check(image);
                if (unreadable) return failWith(unreadable);
                if (cancel !== abort) return;
                // 中止で Worker を作り直しても取得済みの重みは再利用する。
                weights ??= loadWeights().catch((error) => {
                    weights = undefined;
                    throw error;
                });
                const buffer = await weights.catch(() => undefined);
                if (!buffer) return failWith("unavailable");
                if (cancel !== abort) return;
                const initial = !worker;
                worker ??= workerFactory();
                const target = worker;
                const frame = JSON.stringify(corners);
                const reuse = remote && last?.image === image && last.corners === frame;
                last = undefined;
                target.onmessageerror = fail;
                // Worker のファイルを取れなかったときの error は、文を持たない。
                target.onerror = (event) =>
                    failWith("message" in event ? "undecodable" : "unavailable");
                target.onmessage = ({ data }: MessageEvent<Reply>) => {
                    if (cancel !== abort) return;
                    if (data === "canvas") {
                        rasterize(image, document.createElement("canvas"))
                            .then((pixels) => {
                                if (cancel !== abort) return;
                                if ("reason" in pixels) {
                                    if (finish()) resolve(pixels);
                                    return;
                                }
                                target.postMessage(
                                    { image: pixels, corners, remote } satisfies Request,
                                    [pixels.data.buffer],
                                );
                            })
                            .catch(fail);
                    } else if (data === "invalidModel") {
                        weights = undefined;
                        failWith("unavailable");
                    } else if (finish()) {
                        if (data.ok && data.reading.review === "available")
                            last = { image, corners: frame };
                        resolve(data);
                    }
                };
                target.postMessage({
                    image,
                    corners,
                    reuse,
                    remote,
                    weights: initial ? buffer : undefined,
                } satisfies Request);
            }
            start().catch(fail);
        });
    }
    function dispose() {
        disposed = true;
        cancel?.();
        stop();
        weights = undefined;
    }
    return { read, dispose };
}

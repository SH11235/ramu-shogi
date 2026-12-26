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

export function createBoardReader({
    workerFactory = createWorker,
}: {
    workerFactory?: () => Worker;
} = {}) {
    let worker: Worker | undefined;
    let weights: Promise<ArrayBuffer> | undefined;
    let cancel: (() => void) | undefined;
    let disposed = false;

    function stop() {
        worker?.terminate();
        worker = undefined;
    }
    function read(
        image: Blob,
        { corners, signal }: { corners?: BoardCorners; signal?: AbortSignal } = {},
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
                target.onerror = target.onmessageerror = fail;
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
                                target.postMessage({ image: pixels, corners } satisfies Request, [
                                    pixels.data.buffer,
                                ]);
                            })
                            .catch(fail);
                    } else if (data === "invalidModel") {
                        weights = undefined;
                        failWith("unavailable");
                    } else if (finish()) resolve(data);
                };
                target.postMessage({
                    image,
                    corners,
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

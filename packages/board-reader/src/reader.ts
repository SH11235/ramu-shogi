import { type Assets, type Reply, type Request, rasterize } from "./image";
import type { BoardCorners, BoardReadResult } from "./types";

type FailureReason = Extract<BoardReadResult, { ok: false }>["reason"];

type AssetName = keyof Assets;

const FILES: Record<AssetName, URL> = {
    model: new URL("./model.bin", import.meta.url),
    ryoko: new URL("./ryoko.bin", import.meta.url),
    wood: new URL("./wood.bin", import.meta.url),
    kernel: new URL("./conv.wasm", import.meta.url),
};
const NAMES = Object.keys(FILES) as AssetName[];
/** `model` が届いてから、ほかのファイルを待つ長さ。過ぎたら無しで読み、届いた後の読み取りから使う。 */
const EXTRA_WAIT = 5000;

/** 取れなかったファイルは次に頼まれたときに取り直し、取れたファイルは持っておく。 */
function createAssets(signal: AbortSignal) {
    const loaded: Partial<Assets> = {};
    const coming = new Map<AssetName, Promise<void>>();
    async function fetchFile(name: AssetName) {
        const response = await fetch(FILES[name], { signal });
        // 無いファイルの代わりに、アプリのページが 200 で届くことがある。
        const isPage = response.headers.get("content-type")?.includes("text/html");
        if (!response.ok || isPage) throw new Error(`Cannot load ${name}`);
        loaded[name] = await response.arrayBuffer();
    }
    function get(name: AssetName) {
        if (loaded[name]) return Promise.resolve();
        const going = coming.get(name) ?? fetchFile(name).finally(() => coming.delete(name));
        coming.set(name, going);
        return going;
    }
    return {
        loaded,
        /** `model` が取れなければ断る。 */
        async load() {
            const [model, ...extras] = NAMES.map(get);
            const settled = Promise.allSettled(extras);
            await model;
            await new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, EXTRA_WAIT);
                void settled.then(() => {
                    clearTimeout(timer);
                    resolve();
                });
            });
        },
    };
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
    const closing = new AbortController();
    const assets = createAssets(closing.signal);
    let worker: Worker | undefined;
    /** いまの Worker に渡したファイル。 */
    let sent = new Set<AssetName>();
    let cancel: (() => void) | undefined;
    let last: { image: Blob; corners?: string } | undefined;
    let disposed = false;

    function stop() {
        worker?.terminate();
        last = undefined;
        worker = undefined;
        sent = new Set();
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
                const isLoaded = await assets.load().then(
                    () => true,
                    () => false,
                );
                if (!isLoaded) return failWith("unavailable");
                if (cancel !== abort) return;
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
                        delete assets.loaded.model;
                        failWith("unavailable");
                    } else if (finish()) {
                        if (data.ok && data.reading.review === "available")
                            last = { image, corners: frame };
                        resolve(data);
                    }
                };
                const fresh = NAMES.filter((name) => assets.loaded[name] && !sent.has(name));
                for (const name of fresh) sent.add(name);
                target.postMessage({
                    image,
                    corners,
                    reuse,
                    remote,
                    assets: Object.fromEntries(fresh.map((name) => [name, assets.loaded[name]])),
                } satisfies Request);
            }
            start().catch(fail);
        });
    }
    function dispose() {
        disposed = true;
        closing.abort();
        cancel?.();
        stop();
    }
    return { read, dispose };
}

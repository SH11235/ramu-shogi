import { afterEach, expect, it, vi } from "vitest";
import type { Reply, Request } from "./image";
import { createBoardReader } from "./index";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});
const blob = new Blob();
const noBoard = { ok: false, reason: "noBoard" } as const;
function setup() {
    const fetch = vi.fn(async () => new Response("weights"));
    vi.stubGlobal("fetch", fetch);
    const size = { naturalWidth: 100, naturalHeight: 100 };
    vi.stubGlobal("Image", function Image(this: HTMLImageElement) {
        queueMicrotask(() => this.onload?.(new Event("load")));
        Object.assign(this, size);
    });
    const worker = {
        terminate: vi.fn(),
        onmessage: null as null | ((event: MessageEvent<Reply>) => void),
        onerror: null as null | ((event: Event) => void),
        postMessage: vi.fn((_request: Request) =>
            queueMicrotask(() =>
                worker.onmessage?.(new MessageEvent("message", { data: noBoard })),
            ),
        ),
    };
    const factory = vi.fn(() => worker as unknown as Worker);
    const reader = createBoardReader({ workerFactory: factory });
    return { reader, fetch, worker, factory, size };
}
/** 読み取りごとに、Worker へ渡したファイル。 */
const sentAssets = ({ postMessage }: ReturnType<typeof setup>["worker"]) =>
    postMessage.mock.calls.map(([{ assets }]) => Object.keys(assets ?? {}).sort());
it("取得失敗の次に再取得し、以降は重みとWorkerを使い回す", async () => {
    const { reader, fetch, worker, factory } = setup();
    fetch.mockRejectedValueOnce(Error("offline"));
    expect(await reader.read(blob)).toEqual({ ok: false, reason: "unavailable" });
    expect(await reader.read(blob)).toEqual(noBoard);
    expect(await reader.read(blob)).toEqual(noBoard);
    // 4 つのうち、取れなかった 1 つだけを取り直す。
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(sentAssets(worker)).toEqual([["kernel", "model", "ryoko", "wood"], []]);
    reader.dispose();
    expect(worker.terminate).toHaveBeenCalledOnce();
});
it("次の読み取りで実行中のWorkerを止め、古い応答を捨てる", async () => {
    const { reader, fetch, worker, factory } = setup();
    worker.postMessage.mockImplementationOnce(() => {});
    const first = reader.read(blob);
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce());
    const late = worker.onmessage;
    const next = reader.read(blob);
    late?.(new MessageEvent("message", { data: "invalidModel" }));
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(await next).toEqual(noBoard);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(4);
    // 作り直した Worker には、持っているファイルを渡し直す。
    expect(sentAssets(worker)[1]).toEqual(["kernel", "model", "ryoko", "wood"]);
    reader.dispose();
});
it("追加の重みが届かなければ待ち切らずに読み、届いた後の読み取りから渡す", async () => {
    vi.useFakeTimers();
    const { reader, fetch, worker } = setup();
    let arrive = (_: Response) => {};
    fetch
        .mockResolvedValueOnce(new Response("model"))
        .mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    arrive = resolve;
                }),
        )
        .mockRejectedValueOnce(Error("offline"))
        // 無いファイルの代わりに届いた、アプリのページ。
        .mockResolvedValueOnce(
            new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }),
        );
    const first = reader.read(blob);
    await vi.advanceTimersByTimeAsync(4900);
    expect(worker.postMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(await first).toEqual(noBoard);
    arrive(new Response("ryoko"));
    expect(await reader.read(blob)).toEqual(noBoard);
    expect(sentAssets(worker)).toEqual([["model"], ["kernel", "ryoko", "wood"]]);
    expect(fetch).toHaveBeenCalledTimes(6);
    reader.dispose();
});
it("送ってよいかは呼び出しどおりに渡し、同じ画像と囲みの読み直しだけで前の結果を使わせる", async () => {
    const { reader, worker } = setup();
    const corners = [
        [0, 0],
        [9, 0],
        [9, 9],
        [0, 9],
    ] as const;
    const reading = { squares: [], needsCheck: false, corners, review: "available" } as const;
    worker.postMessage.mockImplementation(() =>
        queueMicrotask(() =>
            worker.onmessage?.(
                new MessageEvent("message", {
                    data: { ok: true, reading: { ...reading, squares: [] } },
                }),
            ),
        ),
    );
    const other = new Blob();
    await reader.read(blob);
    await reader.read(blob, { remote: true });
    await reader.read(blob, { remote: true, corners });
    await reader.read(blob, { corners });
    await reader.read(other, { remote: true, corners });
    expect(worker.postMessage.mock.calls.map(([{ remote, reuse }]) => [!!remote, !!reuse])).toEqual(
        [
            [false, false],
            [true, true],
            [true, false],
            [false, false],
            [true, false],
        ],
    );
    reader.dispose();
});
it("取得前・取得中の中止と破棄をAbortErrorで知らせる", async () => {
    const { reader, factory } = setup();
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const pending = reader.read(blob, options);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await expect(reader.read(blob, options)).rejects.toMatchObject({ name: "AbortError" });
    const last = reader.read(blob);
    reader.dispose();
    await expect(last).rejects.toMatchObject({ name: "AbortError" });
    await expect(reader.read(blob)).rejects.toMatchObject({ name: "AbortError" });
    expect(factory).not.toHaveBeenCalled();
});
it("代替経路では元の寸法と縮小した画素を送る", async () => {
    const { reader, worker } = setup();
    const bitmap = { width: 20000, height: 6000, close: vi.fn() };
    const decode = vi.fn(async () => bitmap);
    vi.stubGlobal("createImageBitmap", decode);
    const data = new Uint8ClampedArray(4);
    const ctx = { fillRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
    worker.postMessage.mockImplementationOnce(() =>
        worker.onmessage?.(new MessageEvent("message", { data: "canvas" })),
    );
    expect(await reader.read(blob)).toEqual(noBoard);
    expect(decode).toHaveBeenCalledWith(blob, { imageOrientation: "from-image" });
    expect(worker.postMessage.mock.calls[1][0].image).toEqual({
        originalWidth: 20000,
        originalHeight: 6000,
        width: 4096,
        height: 1229,
        data,
    });
    expect(bitmap.close).toHaveBeenCalledOnce();
    reader.dispose();
});
it("大きすぎる画像は、展開する前に断る", async () => {
    const { reader, factory, size } = setup();
    // 5,000 万画素のカメラの写真。
    Object.assign(size, { naturalWidth: 8160, naturalHeight: 6120 });
    expect(await reader.read(blob)).toEqual(noBoard);
    Object.assign(size, { naturalWidth: 12000, naturalHeight: 9000 });
    expect(await reader.read(blob)).toEqual({ ok: false, reason: "tooLarge" });
    expect(factory).toHaveBeenCalledOnce();
    reader.dispose();
});
it("Workerのファイルを取れないことを、画像の失敗と分ける", async () => {
    const { reader, worker } = setup();
    for (const [event, reason] of [
        [new Event("error"), "unavailable"],
        [Object.assign(new Event("error"), { message: "Uncaught Error" }), "undecodable"],
    ] as const) {
        worker.postMessage.mockImplementationOnce(() => worker.onerror?.(event));
        expect(await reader.read(blob)).toEqual({ ok: false, reason });
    }
    reader.dispose();
});

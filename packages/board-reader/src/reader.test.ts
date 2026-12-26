import { afterEach, expect, it, vi } from "vitest";
import type { Reply, Request } from "./image";
import { createBoardReader } from "./index";

afterEach(() => vi.unstubAllGlobals());
const blob = new Blob();
const noBoard = { ok: false, reason: "noBoard" } as const;
function setup() {
    const fetch = vi.fn(async () => new Response("weights"));
    vi.stubGlobal("fetch", fetch);
    const worker = {
        terminate: vi.fn(),
        onmessage: null as null | ((event: MessageEvent<Reply>) => void),
        postMessage: vi.fn((_request: Request) =>
            queueMicrotask(() =>
                worker.onmessage?.(new MessageEvent("message", { data: noBoard })),
            ),
        ),
    };
    const factory = vi.fn(() => worker as unknown as Worker);
    return { reader: createBoardReader({ workerFactory: factory }), fetch, worker, factory };
}
it("取得失敗の次に再取得し、以降は重みとWorkerを使い回す", async () => {
    const { reader, fetch, worker, factory } = setup();
    fetch.mockRejectedValueOnce(Error("offline"));
    expect(await reader.read(blob)).toEqual({ ok: false, reason: "unavailable" });
    expect(await reader.read(blob)).toEqual(noBoard);
    expect(await reader.read(blob)).toEqual(noBoard);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(worker.postMessage.mock.calls[0][0].weights).toBeInstanceOf(ArrayBuffer);
    expect(worker.postMessage.mock.calls[1][0].weights).toBeUndefined();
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
    expect(fetch).toHaveBeenCalledOnce();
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

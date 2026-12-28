import { afterEach, expect, it, vi } from "vitest";
import { accelerate, infer, parseModel } from "./cnn";
import wasm from "./conv.wasm?url&inline";
import weights from "./model.bin?url&inline";
import type { ReviewTask } from "./recognize";
import { runReview } from "./remote";
import type { BoardReading } from "./types";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});
it("preserves the reference CNN probabilities across calls", async () => {
    const model = parseModel(await (await fetch(weights)).arrayBuffer());
    const cells = Float32Array.from({ length: 3072 * 3 }, (_, i) => ((i * 17) % 251) / 250);
    const expected = infer(model, cells, 3);
    accelerate(model, await WebAssembly.compile(await (await fetch(wasm)).arrayBuffer()));
    const actual = infer(model, cells, 3);
    for (const [i, x] of actual.entries()) expect(x).toBeCloseTo(expected[i], 4);
});
function setup() {
    const reading: BoardReading = {
        squares: [],
        needsCheck: false,
        corners: [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ],
    };
    const task: ReviewTask = {
        cells: new Float32Array(81 * 3072).fill(1, 3072, 6144),
        *steps() {
            yield { indices: [1], shifted: false };
            yield { indices: [1], shifted: true };
            return [{ piece: "G", choices: ["G"], doubtful: true }];
        },
    };
    const send = vi.fn(async (_url: string, _options: RequestInit) => {
        const out = new Float32Array(58);
        for (let i = 0; i < out.length; i += 29) out[i] = 1;
        return new Response(out.buffer, {
            headers: { "Content-Type": "application/octet-stream" },
        });
    });
    vi.stubGlobal("fetch", send);
    return { reading, task, send };
}
it("requires opt-in and sends only the requested crop", async () => {
    const { reading, task, send } = setup();
    await runReview(reading, task);
    expect(send).not.toHaveBeenCalled();
    expect(reading.review).toBe("available");
    await runReview(reading, task, true);
    expect(reading.review).toBe("completed");
    expect(send).toHaveBeenCalledTimes(5);
    for (const [, options] of send.mock.calls) {
        expect(options.body).toEqual(new Uint8Array(3072).fill(255));
        expect(options.credentials).toBe("omit");
    }
});
it.each([
    [16, false, false],
    [17, false, true],
    [16, true, true],
])("印が %i 個残り、囲みの警告が前に %s なら、%s にする", async (count, before, after) => {
    const { reading, task } = setup();
    reading.needsCheck = before;
    task.steps = function* () {
        yield { indices: [1], shifted: false };
        return Array.from({ length: 81 }, (_, i) => ({
            piece: "G",
            choices: ["G"],
            doubtful: i < count,
        }));
    };
    await runReview(reading, task, true);
    expect(reading).toMatchObject({ review: "completed", needsCheck: after });
});
it("discards the whole review on an invalid follow-up", async () => {
    const { reading, task, send } = setup();
    const valid = send.getMockImplementation();
    if (!valid) throw Error();
    send.mockImplementationOnce(valid).mockResolvedValueOnce(
        new Response(new Uint8Array(232), {
            headers: { "Content-Type": "application/octet-stream" },
        }),
    );
    await runReview(reading, task, true);
    expect(reading.review).toBe("failed");
    expect(reading.squares).toEqual([]);
});
it("restores the original order for shifted and rotated rows", async () => {
    const { reading, task, send } = setup();
    let result: Float32Array | undefined;
    task.steps = function* () {
        yield { indices: [1], shifted: false };
        result = yield { indices: [1], shifted: true };
        return [];
    };
    let call = 0;
    send.mockImplementation(async () => {
        const n = call++;
        const out = new Float32Array(58);
        out[n] = 1;
        out[29 + n] = 1;
        return new Response(out.buffer, {
            headers: { "Content-Type": "application/octet-stream" },
        });
    });
    await runReview(reading, task, true);
    expect(reading.review).toBe("completed");
    expect(Array.from(result ?? []).flatMap((x, i) => (x ? [i % 29] : []))).toEqual([
        1, 2, 2, 1, 3, 4, 4, 3,
    ]);
});
it("splits three candidates into independent pairs and rolls back on any failure", async () => {
    const { reading, task, send } = setup();
    task.steps = function* () {
        yield { indices: [0, 1, 2], shifted: false };
        return [{ piece: "G", choices: ["G"], doubtful: true }];
    };
    send.mockRejectedValueOnce(new Error("offline"));
    await runReview(reading, task, true);
    expect(reading.review).toBe("failed");
    expect(reading.squares).toEqual([]);
    expect(send.mock.calls.map(([, options]) => (options.body as Uint8Array).length)).toEqual([
        3072, 3072, 3072,
    ]);
});

it("retries only the failed crop up to three times, preserving successful siblings", async () => {
    vi.useFakeTimers();
    const { reading, task, send } = setup();
    task.steps = function* () {
        yield { indices: [0, 1], shifted: false };
        return [];
    };
    const valid = send.getMockImplementation();
    if (!valid) throw Error();
    send.mockImplementationOnce(valid)
        .mockResolvedValueOnce(new Response(null, { status: 500 }))
        .mockRejectedValueOnce(new TypeError("network"))
        .mockResolvedValueOnce(new Response(null, { status: 502 }));
    const done = runReview(reading, task, true);
    await vi.runAllTimersAsync();
    await done;
    expect(send.mock.calls.map(([, o]) => (o.body as Uint8Array)[0])).toEqual([
        0, 255, 255, 255, 255,
    ]);
    expect(reading.review).toBe("completed");
    expect(vi.getTimerCount()).toBe(0);
});

it("shares three retries across parallel failures and keeps the local reading", async () => {
    vi.useFakeTimers();
    const { reading, task, send } = setup();
    task.steps = function* () {
        yield { indices: [0, 1, 2], shifted: false };
        return [];
    };
    send.mockImplementation(async () => new Response(null, { status: 504 }));
    const done = runReview(reading, task, true);
    await vi.runAllTimersAsync();
    await done;
    expect(send.mock.calls.length).toBeLessThanOrEqual(6);
    expect(reading.review).toBe("failed");
    expect(vi.getTimerCount()).toBe(0);
});

it.each([400, 403, 429, 503])(
    "does not retry a permanent error or cooldown (%i)",
    async (status) => {
        const { reading, task, send } = setup();
        send.mockResolvedValue(
            new Response(null, { status, headers: status === 503 ? { "Retry-After": "60" } : {} }),
        );
        await runReview(reading, task, true);
        expect(send).toHaveBeenCalledOnce();
        expect(reading.review).toBe("failed");
    },
);

it("aborts the remaining retries when another crop is refused", async () => {
    vi.useFakeTimers();
    const { reading, task, send } = setup();
    task.steps = function* () {
        yield { indices: [1, 2], shifted: false };
        return [];
    };
    send.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(
        new Response(null, { status: 429 }),
    );
    const done = runReview(reading, task, true);
    await vi.runAllTimersAsync();
    await done;
    expect(send).toHaveBeenCalledTimes(2);
    expect(reading.review).toBe("failed");
});
it("the 1500ms deadline includes the first call and the retry", async () => {
    vi.useFakeTimers();
    const { reading, task, send } = setup();
    send.mockRejectedValueOnce(new TypeError("offline")).mockImplementation(
        async (_, options) =>
            new Promise<Response>((_, reject) => {
                options.signal?.addEventListener("abort", () => reject(new TypeError("aborted")));
            }),
    );
    const done = runReview(reading, task, true);
    await vi.advanceTimersByTimeAsync(1499);
    expect(reading.review).toBe("available");
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(send).toHaveBeenCalledTimes(2);
    expect(reading.review).toBe("failed");
});

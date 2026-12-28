import { afterEach, expect, it, vi } from "vitest";
import { accelerate, infer, parseModel } from "./cnn";
import wasm from "./conv.wasm?url&inline";
import weights from "./model.bin?url&inline";
import type { ReviewTask } from "./recognize";
import { runReview } from "./remote";
import type { BoardReading } from "./types";

afterEach(() => {
    vi.unstubAllGlobals();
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
        const out = new Float32Array(_url.endsWith("pair") ? 58 : 232);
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
    expect(send).toHaveBeenCalledTimes(2);
    for (const [, options] of send.mock.calls) {
        expect(options.body).toEqual(new Uint8Array(3072).fill(255));
        expect(options.credentials).toBe("omit");
    }
});
it("discards the whole review on an invalid follow-up", async () => {
    const { reading, task, send } = setup();
    const valid = send.getMockImplementation();
    if (!valid) throw Error();
    send.mockImplementationOnce(valid).mockResolvedValueOnce(
        new Response(new Uint8Array(928), {
            headers: { "Content-Type": "application/octet-stream" },
        }),
    );
    await runReview(reading, task, true);
    expect(reading.review).toBe("failed");
    expect(reading.squares).toEqual([]);
});

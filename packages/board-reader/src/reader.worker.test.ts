import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Assets, Raster, Reply, Request } from "./image";
import { type ReviewTask, recognize } from "./recognize";

vi.mock("./cnn", () => ({
    accelerate: vi.fn(),
    parseModel: () => [],
    parseRyoko: () => {
        throw Error("broken");
    },
}));
vi.mock("./recognize", () => ({ recognize: vi.fn() }));

const image: Raster = {
    width: 1,
    height: 1,
    originalWidth: 2,
    originalHeight: 2,
    data: new Uint8ClampedArray(4),
};
const corners = [
    [0, 0],
    [2, 0],
    [2, 2],
    [0, 2],
] as const;
const assets: Partial<Assets> = {
    model: new ArrayBuffer(1),
    ryoko: new ArrayBuffer(1),
    wood: new ArrayBuffer(1),
    kernel: new ArrayBuffer(1),
};
const send = vi.fn(async (_url: string, _options: RequestInit) => {
    const scores = new Float32Array(58);
    scores[0] = scores[29] = 1;
    return new Response(scores.buffer, {
        headers: { "Content-Type": "application/octet-stream" },
    });
});

/** 新しい Worker に頼み、返事を待つ関数。 */
async function createWorker() {
    vi.resetModules();
    const replies: Reply[] = [];
    const scope = {
        onmessage: undefined as undefined | ((event: { data: Request }) => Promise<void>),
        postMessage: (reply: Reply) => replies.push(structuredClone(reply)),
    };
    vi.stubGlobal("self", scope);
    await import("./reader.worker");
    return async (request: Request) => {
        await scope.onmessage?.({ data: request });
        return replies[replies.length - 1];
    };
}

beforeEach(() => {
    vi.stubGlobal("fetch", send);
    // どの画像にも、サーバーで読み直せる升が 1 つある。
    vi.mocked(recognize).mockImplementation((_image, _model, _corners, _ryoko, _wood, prepare) => {
        const task: ReviewTask = {
            cells: new Float32Array(81 * 3072),
            *steps() {
                yield { indices: [4], shifted: false };
                return [{ piece: "G", choices: ["G"], doubtful: false }];
            },
        };
        prepare?.(task);
        return {
            ok: true,
            reading: {
                squares: [{ piece: "+S", choices: ["+S", "G"], doubtful: true }],
                needsCheck: false,
                corners,
            },
        };
    });
});
afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

it.each(["", "false", "1"])(
    "ビルドの設定が %j なら、頼まれても画像のどの部分も送らない",
    async (setting) => {
        vi.stubEnv("VITE_BOARD_REVIEW", setting);
        const ask = await createWorker();
        for (const request of [
            { image, assets },
            { image, remote: true },
            { image, remote: true, reuse: true },
            { image, remote: true, corners },
        ]) {
            const reply = await ask(request);
            expect(reply).toMatchObject({ ok: true, reading: { squares: [{ piece: "+S" }] } });
            expect(reply).not.toHaveProperty("reading.review");
        }
        expect(send).not.toHaveBeenCalled();
    },
);

it("有効なビルドでも、頼まれた回だけ送る", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    const ask = await createWorker();
    expect(await ask({ image, assets })).toMatchObject({ reading: { review: "available" } });
    expect(await ask({ image, corners })).toMatchObject({ reading: { review: "available" } });
    // 前の結果を使ってよいとだけ言われても、送ってよいとは限らない。
    await ask({ image, reuse: true });
    expect(send).not.toHaveBeenCalled();
    const read = vi.mocked(recognize).mock.calls.length;
    expect(await ask({ image, remote: true, reuse: true })).toMatchObject({
        reading: { review: "completed", squares: [{ piece: "G" }] },
    });
    expect(send).toHaveBeenCalledOnce();
    // 読み直しは、前の読み取りを使い回す。
    expect(recognize).toHaveBeenCalledTimes(read);
});

it("追加の重みや Wasm が壊れていても、使えるものだけで読む", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "");
    const ask = await createWorker();
    expect(await ask({ image })).toBe("invalidModel");
    expect(await ask({ image, assets, corners })).toMatchObject({ ok: true, reading: { corners } });
    expect(vi.mocked(recognize).mock.calls[0].slice(1, 5)).toEqual([
        [],
        // 展開した大きさに合わせた四隅。
        [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ],
        undefined,
        [],
    ]);
});

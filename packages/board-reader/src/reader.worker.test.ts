import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { accelerate } from "./cnn";
import type { Assets, Raster, Reply, Request } from "./image";
import { type ReviewTask, recognize } from "./recognize";

/** 中身の無いファイルは、壊れているものとして断る。 */
const parse = vi.hoisted(() => ({ byteLength }: ArrayBuffer) => {
    if (!byteLength) throw Error("broken");
    return [];
});
vi.mock("./cnn", () => ({ accelerate: vi.fn(), parseModel: parse, parseRyoko: parse }));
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
    // 中身の無い WebAssembly の始まりの 8 バイト。
    kernel: new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]).buffer,
};
const send = vi.fn(async (_url: string, _options: RequestInit) => {
    const scores = new Float32Array(58);
    scores[0] = scores[29] = 1;
    return new Response(scores.buffer, {
        headers: { "Content-Type": "application/octet-stream" },
    });
});

/** 新しい Worker に頼み、返事を待つ関数。`broken` は、壊れていると知らせてきたファイル。 */
async function createWorker() {
    vi.resetModules();
    const replies: Reply[] = [];
    const scope = {
        onmessage: undefined as undefined | ((event: { data: Request }) => Promise<void>),
        postMessage: (reply: Reply) => replies.push(structuredClone(reply)),
    };
    vi.stubGlobal("self", scope);
    await import("./reader.worker");
    const ask = async (request: Request) => {
        await scope.onmessage?.({ data: request });
        return replies[replies.length - 1];
    };
    const broken = () =>
        replies.flatMap((reply) =>
            typeof reply === "object" && "broken" in reply ? reply.broken : [],
        );
    return { ask, broken };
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
        const { ask } = await createWorker();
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
    const { ask } = await createWorker();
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

it("作り直した Worker で送る升が決まらなければ、頼まれても、読み直したとは返さない", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    const { ask } = await createWorker();
    vi.mocked(recognize).mockImplementation(() => ({
        ok: true,
        reading: { squares: [], needsCheck: false, corners },
    }));
    const reply = await ask({ image, assets, remote: true, reuse: true });
    expect(reply).toMatchObject({ ok: true });
    expect(reply).not.toHaveProperty("reading.review");
    expect(send).not.toHaveBeenCalled();
});

it("サーバーの読み直しと一緒に届いた重みを、次の画像から使う", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    const { ask } = await createWorker();
    const { ryoko, ...first } = assets;
    await ask({ image, assets: first });
    await ask({ image, remote: true, reuse: true, assets: { ryoko } });
    await ask({ image });
    const used = vi.mocked(recognize).mock.calls.map(([, , , given]) => given);
    expect(used).toEqual([undefined, []]);
    // Wasm は、使える重みの 1 つずつに 1 回だけ付ける。
    expect(accelerate).toHaveBeenCalledTimes(2);
});

it("追加の重みや Wasm が壊れていても使えるものだけで読み、壊れていたものを知らせる", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "");
    const { ask, broken } = await createWorker();
    const empty = new ArrayBuffer(0);
    expect(await ask({ image, assets: { model: empty } })).toEqual({
        ok: false,
        reason: "unavailable",
    });
    expect(
        await ask({ image, assets: { ...assets, ryoko: empty, kernel: empty }, corners }),
    ).toMatchObject({ ok: true, reading: { corners } });
    expect(broken()).toEqual(["model", "ryoko", "kernel"]);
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

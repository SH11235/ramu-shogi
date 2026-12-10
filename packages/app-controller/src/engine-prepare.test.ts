import type { EngineClient } from "@shogi/engine-client";
import { describe, expect, it, vi } from "vitest";
import { loadEngineNnue, prepareEngine, setEngineMultiPv } from "./engine-prepare";

function createClient(options: { withLoadNnue?: boolean; rejectOption?: string } = {}) {
    const calls: string[] = [];
    const client = {
        init: vi.fn(async (opts?: unknown) => {
            calls.push(`init ${JSON.stringify(opts ?? null)}`);
        }),
        setOption: vi.fn(async (name: string, value: string | number | boolean) => {
            calls.push(`${name}=${value}`);
            if (name === options.rejectOption) throw new Error(`unsupported ${name}`);
        }),
        ...(options.withLoadNnue === false
            ? {}
            : {
                  loadNnue: vi.fn(async (nnueId: string) => {
                      calls.push(`loadNnue ${nnueId}`);
                  }),
              }),
    } as unknown as EngineClient;
    return { client, calls };
}

describe("prepareEngine", () => {
    it("起動 → 評価関数 → FV_SCALE → MultiPV → USI_Hash の順に当てる", async () => {
        const { client, calls } = createClient();
        const ready = await prepareEngine(client, {
            init: { threads: 4 },
            nnue: { nnueId: "net", fvScale: 24 },
            multiPv: 3,
            hashMb: 512,
        });
        expect(ready).toBe(true);
        expect(calls).toEqual([
            'init {"threads":4}',
            "loadNnue net",
            "FV_SCALE=24",
            "MultiPV=3",
            "USI_Hash=512",
        ]);
    });

    it("FV_SCALE が無ければエンジンの既定のままにする", async () => {
        const { client, calls } = createClient();
        await prepareEngine(client, { nnue: { nnueId: "net" } });
        expect(calls).toEqual(["init null", "loadNnue net"]);
    });

    it("評価関数を読み込まないときだけ、求められたら駒得の評価を有効にする", async () => {
        const none = createClient();
        await prepareEngine(none.client, { nnue: null, materialFallback: true });
        expect(none.calls).toEqual(["init null", "MaterialLevel=9"]);

        const loaded = createClient();
        await prepareEngine(loaded.client, { nnue: { nnueId: "net" }, materialFallback: true });
        expect(loaded.calls).not.toContain("MaterialLevel=9");

        const external = createClient({ withLoadNnue: false });
        await prepareEngine(external.client, { nnue: null, materialFallback: false });
        expect(external.calls).toEqual(["init null"]);
    });

    it("評価関数を読み込めないエンジンでは、評価関数を決める関数を呼ばない", async () => {
        const { client, calls } = createClient({ withLoadNnue: false });
        const resolve = vi.fn(async () => ({ nnueId: "net", fvScale: 24 }));
        await prepareEngine(client, { nnue: resolve, materialFallback: true });
        expect(resolve).not.toHaveBeenCalled();
        expect(calls).toEqual(["init null", "MaterialLevel=9"]);
    });

    it("MultiPV を受け付けないエンジンでも、準備を続ける", async () => {
        const { client, calls } = createClient({ rejectOption: "MultiPV" });
        const ready = await prepareEngine(client, { multiPv: 3, hashMb: 64 });
        expect(ready).toBe(true);
        expect(calls).toEqual(["init null", "MultiPV=3", "USI_Hash=64"]);
    });

    it("途中で別の準備に替わったら、そこでやめて false を返す", async () => {
        const { client, calls } = createClient();
        let current = true;
        const resolve = vi.fn(async () => {
            current = false;
            return { nnueId: "net", fvScale: 24 };
        });
        const ready = await prepareEngine(client, {
            nnue: resolve,
            multiPv: 3,
            isCurrent: () => current,
        });
        expect(ready).toBe(false);
        expect(calls).toEqual(["init null"]);
    });

    it("評価関数の段のあとに別の準備に替わっていたら、残りの設定を当てずに false を返す", async () => {
        const { client, calls } = createClient();
        let checks = 0;
        const ready = await prepareEngine(client, {
            nnue: null,
            multiPv: 3,
            isCurrent: () => ++checks < 2,
        });
        expect(ready).toBe(false);
        expect(calls).toEqual(["init null"]);
    });

    it("最後の設定を当てたあとに別の準備に替わっていたら false を返す", async () => {
        const { client } = createClient();
        let checks = 0;
        const ready = await prepareEngine(client, {
            multiPv: 3,
            isCurrent: () => ++checks < 4,
        });
        expect(ready).toBe(false);
        expect(client.setOption).toHaveBeenCalledWith("MultiPV", "3");
    });

    it("評価関数の読み込みに失敗したら、そのまま投げる", async () => {
        const { client } = createClient();
        vi.mocked(client.loadNnue as NonNullable<EngineClient["loadNnue"]>).mockRejectedValueOnce(
            new Error("broken"),
        );
        await expect(
            prepareEngine(client, { nnue: { nnueId: "net" }, materialFallback: true }),
        ).rejects.toThrow("broken");
        expect(client.setOption).not.toHaveBeenCalled();
    });
});

describe("loadEngineNnue", () => {
    it("決める関数が null を返したら読み込まない", async () => {
        const { client, calls } = createClient();
        await expect(loadEngineNnue(client, async () => null)).resolves.toBe("skipped");
        expect(calls).toEqual([]);
    });
});

describe("setEngineMultiPv", () => {
    it("MultiPV を文字列で送る", async () => {
        const { client } = createClient();
        await setEngineMultiPv(client, 5);
        expect(client.setOption).toHaveBeenCalledWith("MultiPV", "5");
    });
});

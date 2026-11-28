import { afterEach, describe, expect, it, vi } from "vitest";
import {
    buildThreadOptions,
    resolveStudyThreads,
    splitStudyBatchThreads,
    threadCapOf,
} from "./threadOptions";

describe("buildThreadOptions", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("エンジンの上限より多い数は出さず、自動の数も上限に合わせる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 20 });
        const options = buildThreadOptions({ compact: true, maxThreads: 8 });
        expect(options.map((option) => option.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
        expect(options[0].label).toBe("自動（8）");
    });

    it("上限の無いエンジンは、端末のコア数まで出す", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 12 });
        const options = buildThreadOptions();
        expect(options.at(-1)?.value).toBe(12);
        expect(options[0].label).toBe("自動（推奨: 6）");
    });
});

describe("threadCapOf", () => {
    const createClient = () => {
        throw new Error("テストではエンジンを作らない");
    };
    const engines = [
        { id: "wasm", label: "内蔵", createClient, maxThreads: 8 },
        { id: "ext", label: "外部", createClient, kind: "external" as const },
    ];

    it("上限のあるエンジンだけで最小を取り、どれにも無ければ undefined", () => {
        expect(threadCapOf(engines, ["wasm", "ext"])).toBe(8);
        expect(threadCapOf(engines, ["ext"])).toBeUndefined();
        // engineId の無い AI は先頭のエンジン（ここでは wasm）として扱う
        expect(threadCapOf(engines, [undefined])).toBe(8);
        expect(threadCapOf(undefined, [undefined])).toBeUndefined();
    });
});

describe("研究ノートのスレッド数", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("端末の論理 CPU 数やエンジンの上限を超えて保存してある数は、上限で使う", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
        expect(resolveStudyThreads(8, 8)).toBe(4);
        expect(resolveStudyThreads(8, 2)).toBe(2);
        expect(resolveStudyThreads(0, 8)).toBe(2);
    });

    // Web は wasm のスレッドの上限（8）をエンジンの上限として渡すので、ここに当たるのは上限を持たない
    // Desktop の外部エンジン。
    it("上限を持たないエンジン（Desktop の外部エンジン）でも 32 スレッドまでにする", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 64 });
        expect(resolveStudyThreads(48, undefined)).toBe(32);
        expect(buildThreadOptions({ compact: true }).at(-1)?.value).toBe(32);
    });

    it("全体の解析は 1 局面 1 スレッドで並べ、並べられない分は 1 局面のスレッドに回す", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 16 });
        // Web は 4 局面まで。
        expect(splitStudyBatchThreads({ totalThreads: 3 })).toEqual({
            workers: 3,
            threadsPerWorker: 1,
        });
        expect(splitStudyBatchThreads({ totalThreads: 8 })).toEqual({
            workers: 4,
            threadsPerWorker: 2,
        });
        // Desktop のネイティブの並列は、その上限まで並べる。
        expect(splitStudyBatchThreads({ totalThreads: 8, nativeLimit: 16 })).toEqual({
            workers: 8,
            threadsPerWorker: 1,
        });
    });
});

import type { EngineEventHandler } from "@shogi/engine-client";
import { describe, expect, it } from "vitest";
import {
    DEFAULT_WASM_THREADS,
    reportEngineInitFailures,
    resolveWasmThreads,
} from "./wasm-engine-client";

describe("resolveWasmThreads", () => {
    it.each([undefined, "", "false", "0", "0.5", "-1", "NaN"])(
        "無効値 %s ではマルチスレッド既定値を返す",
        (raw) => {
            expect(resolveWasmThreads(raw)).toBe(DEFAULT_WASM_THREADS);
        },
    );

    it("正の有限値を整数化する", () => {
        expect(resolveWasmThreads("8.9")).toBe(8);
    });
});

describe("reportEngineInitFailures", () => {
    const fakeClient = (initImpl: (emit: EngineEventHandler) => Promise<void>) => {
        let handler: EngineEventHandler = () => {};
        const emit: EngineEventHandler = (event) => handler(event);
        const client = {
            subscribe: (next: EngineEventHandler) => {
                handler = next;
                return () => {};
            },
            init: () => initImpl(emit),
        };
        return { client, emit };
    };
    const initFailed = { type: "error", message: "x", severity: "error" } as const;

    it("初期化の中で失敗の通知が何度出ても、1 回の初期化につき 1 回だけ知らせる", async () => {
        let reported = 0;
        const { client } = fakeClient(async (emit) => {
            emit({ ...initFailed, code: "WASM_INIT_FAILED" });
            emit({ ...initFailed, code: "WASM_INIT_TIMEOUT" });
            throw new Error("init failed");
        });
        const wrapped = reportEngineInitFailures(client, () => reported++);
        await expect(wrapped.init()).rejects.toThrow("init failed");
        expect(reported).toBe(1);
    });

    it("初期化が続けて失敗すれば失敗ごとに数え、成功した初期化は数えない", async () => {
        let reported = 0;
        let fail = true;
        const { client } = fakeClient(async (emit) => {
            if (!fail) return;
            emit({ ...initFailed, code: "WASM_INIT_TIMEOUT" });
            throw new Error("init failed");
        });
        const wrapped = reportEngineInitFailures(client, () => reported++);
        await expect(wrapped.init()).rejects.toThrow();
        await expect(wrapped.init()).rejects.toThrow();
        fail = false;
        await wrapped.init();
        expect(reported).toBe(2);
    });

    it("初期化中の wasm の panic は、失敗の通知が無くても数える", async () => {
        let reported = 0;
        const { client } = fakeClient(async () => {
            throw new Error("RuntimeError: unreachable");
        });
        const wrapped = reportEngineInitFailures(client, () => reported++);
        await expect(wrapped.init()).rejects.toThrow("unreachable");
        expect(reported).toBe(1);
    });

    it("初期化の外の障害・警告・取り消しは数えない", async () => {
        let reported = 0;
        const { client, emit } = fakeClient(async (inner) => {
            inner({ ...initFailed, severity: "warning", code: "WASM_THREADS_INIT_FAILED" });
            throw new Error("engine initialization cancelled");
        });
        const wrapped = reportEngineInitFailures(client, () => reported++);
        await expect(wrapped.init()).rejects.toThrow("cancelled");
        emit({ ...initFailed, code: "WASM_INIT_FAILED" });
        expect(reported).toBe(0);
    });
});

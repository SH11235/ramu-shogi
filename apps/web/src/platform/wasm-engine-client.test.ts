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
    it("初期化の失敗に分類されたエラーだけを知らせる", () => {
        let handler: EngineEventHandler = () => {};
        const client = {
            subscribe: (next: EngineEventHandler) => {
                handler = next;
                return () => {};
            },
        };
        let reported = 0;
        reportEngineInitFailures(client, () => reported++);
        handler({ type: "error", message: "x", severity: "error", code: "WASM_INIT_TIMEOUT" });
        handler({ type: "error", message: "x", severity: "warning", code: "WASM_INIT_FAILED" });
        handler({ type: "error", message: "x", severity: "error", code: "SEARCH_FAILED" });
        handler({ type: "error", message: "x" });
        handler({ type: "bestmove", move: "7g7f" });
        expect(reported).toBe(1);
    });
});

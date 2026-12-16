import { describe, expect, it } from "vitest";
import { confirmTargets, needsConfirm, runBlock } from "./preflight";
import { testArg } from "./testSupport";
import type { ValidateResponse, ValidationPlan } from "./types";

const plan = (outputs: ValidationPlan["outputs"]): ValidationPlan => ({
    inputs: [],
    inputs_truncated: false,
    outputs,
    temp_dirs: [],
    estimated_memory_bytes: null,
    estimated_output_bytes: null,
    estimated_temp_bytes: null,
});

const response = (ok: boolean, outputs: ValidationPlan["outputs"] = []): ValidateResponse => ({
    validation: {
        schema: 1,
        ok,
        errors: [],
        warnings: [],
        deferred_checks: [],
        plan: plan(outputs),
    },
    argv: [],
    conflicts: [],
    free_space: [],
});

describe("confirmTargets", () => {
    const truncate = testArg("truncate", {
        value: { kind: "flag", min_values: 0, max_values: 0 },
        ui: { dangers: ["truncates_output"] },
    });
    const memory = testArg("chunk_size", { ui: { dangers: ["loads_all_into_memory"] } });

    it("上書きされる既存の出力を確かめる対象にする", () => {
        const targets = confirmTargets(
            plan([
                { path: "/out/a", kind: "file", exists: true, on_existing: "overwrite" },
                { path: "/out/b", kind: "file", exists: false, on_existing: "overwrite" },
                { path: "/out/c", kind: "dir", exists: true, on_existing: "resume" },
            ]),
            {},
            [],
        );
        expect(targets.paths).toEqual(["/out/a"]);
        expect(needsConfirm(targets)).toBe(true);
    });

    it("有効にした元に戻せない操作も、上書きが無くても確かめる対象にする", () => {
        const targets = confirmTargets(plan([]), { truncate: true, chunk_size: "0" }, [
            truncate,
            memory,
        ]);
        expect(targets.dangerArgs.map((arg) => arg.id)).toEqual(["truncate"]);
        expect(needsConfirm(targets)).toBe(true);
        expect(needsConfirm(confirmTargets(plan([]), {}, [truncate]))).toBe(false);
    });
});

describe("runBlock", () => {
    const ready = { checking: false, current: true, response: response(true), error: null };
    const base = { validation: ready, pristine: false, blocked: null, starting: false };

    it("今の入力への検証が通っていれば実行できる", () => {
        expect(runBlock(base)).toBeNull();
    });

    it("今の入力への結果が届くまでは、前の入力の成功で実行させない", () => {
        expect(runBlock({ ...base, validation: { ...ready, checking: true } })).toBe("checking");
        expect(runBlock({ ...base, validation: { ...ready, current: false } })).toBe("checking");
    });

    it("検証の呼び出しの失敗・エラー・断られる出力・戻せなかった値・起動中は実行させない", () => {
        expect(runBlock({ ...base, validation: { ...ready, error: "boom" } })).toBe("failed");
        expect(runBlock({ ...base, validation: { ...ready, response: response(false) } })).toBe(
            "errors",
        );
        const refused = response(true, [
            { path: "/out", kind: "dir", exists: true, on_existing: "refuse" },
        ]);
        expect(runBlock({ ...base, validation: { ...ready, response: refused } })).toBe("errors");
        expect(runBlock({ ...base, blocked: "restore" })).toBe("restore");
        expect(runBlock({ ...base, blocked: "required" })).toBe("required");
        expect(runBlock({ ...base, starting: true })).toBe("starting");
    });

    it("開いたばかりのフォームは、エラーでなく入力を促す", () => {
        expect(
            runBlock({
                ...base,
                pristine: true,
                validation: { ...ready, response: response(false) },
            }),
        ).toBe("required");
    });
});

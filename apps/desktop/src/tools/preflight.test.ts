import { describe, expect, it } from "vitest";
import type { ValidateReport, ValidationPlan } from "./api";
import {
    confirmTargets,
    leadSection,
    needsConfirm,
    type PreflightLead,
    preflightLead,
    runBlock,
    skippedOutputs,
} from "./preflight";
import { testArg } from "./testSupport";

const plan = (outputs: ValidationPlan["outputs"]): ValidationPlan => ({
    inputs: [],
    inputs_truncated: false,
    outputs,
    temp_dirs: [],
    estimated_memory_bytes: null,
    estimated_output_bytes: null,
    estimated_temp_bytes: null,
});

const response = (ok: boolean, outputs: ValidationPlan["outputs"] = []): ValidateReport => ({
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

describe("skippedOutputs", () => {
    it("済んだものとして飛ばす既存のファイルだけを数える (フォルダと新しいファイルは数えない)", () => {
        const skipped = skippedOutputs(
            plan([
                { path: "/out/a.bin", kind: "file", exists: true, on_existing: "skip" },
                { path: "/out/b.bin", kind: "file", exists: false, on_existing: "skip" },
                { path: "/out/c.bin", kind: "file", exists: true, on_existing: "overwrite" },
                { path: "/out", kind: "dir", exists: true, on_existing: "skip" },
            ]),
        );
        expect(skipped.map((output) => output.path)).toEqual(["/out/a.bin"]);
        expect(skippedOutputs(null)).toEqual([]);
    });
});

describe("preflightLead", () => {
    const existing = (on_existing: string): ValidationPlan["outputs"][number] => ({
        path: `/data/${on_existing}.psv`,
        kind: "file",
        exists: true,
        on_existing,
    });
    const report = (overrides: {
        outputs?: ValidationPlan["outputs"];
        conflicts?: ValidateReport["conflicts"];
        short?: boolean;
    }): ValidateReport => {
        const base = response(true, overrides.outputs ?? [{ ...existing("new"), exists: false }]);
        return {
            ...base,
            validation: {
                ...base.validation,
                plan: {
                    ...plan(overrides.outputs ?? [{ ...existing("new"), exists: false }]),
                    estimated_output_bytes: overrides.short ? 5000 : null,
                },
            },
            conflicts: overrides.conflicts ?? [],
            free_space: [{ path: "/data", available_bytes: 1000 }],
        };
    };
    const everything = report({
        outputs: [existing("refuse"), existing("overwrite")],
        conflicts: [{ job_id: "j", title: "t", path: "/data/x" }],
        short: true,
    });
    const lead = (input: {
        response?: ValidateReport;
        current?: boolean;
        errorCount?: number;
        warningCount?: number;
        block?: Parameters<typeof preflightLead>[0]["block"];
        startError?: string | null;
    }): PreflightLead["kind"] =>
        preflightLead({
            validation: { current: input.current ?? true, response: input.response ?? null },
            errorCount: input.errorCount ?? 0,
            warningCount: input.warningCount ?? 0,
            block: input.block ?? null,
            startError: input.startError ?? null,
        }).kind;

    it("始められなかった理由 → エラー → 断られる出力 → 競合 → 空き → 押せない理由 → 上書き → 注意 → 実行できる、の順に 1 つ選ぶ", () => {
        const all = { errorCount: 2, warningCount: 3, block: "errors" as const };
        expect(lead({ ...all, response: everything, startError: "boom" })).toBe("start_error");
        expect(lead({ ...all, response: everything })).toBe("errors");
        expect(lead({ ...all, errorCount: 0, response: everything })).toBe("refused");
        expect(
            lead({
                ...all,
                errorCount: 0,
                response: report({
                    outputs: [existing("overwrite")],
                    conflicts: [{ job_id: "j", title: "t", path: "/data/x" }],
                    short: true,
                }),
            }),
        ).toBe("conflict");
        // 新しい出力の見積もりが空きを超える。
        expect(lead({ warningCount: 3, block: "space", response: report({ short: true }) })).toBe(
            "space",
        );
        const overwrite = report({ outputs: [existing("overwrite")] });
        expect(lead({ warningCount: 3, block: "checking", response: overwrite })).toBe("block");
        expect(lead({ warningCount: 3, response: overwrite })).toBe("overwrite");
        expect(lead({ warningCount: 3, response: report({}) })).toBe("warnings");
        expect(lead({ response: report({}) })).toBe("ready");
    });

    it("今の入力に対する結果でなければ、前の結果の上書き・空き不足を言わない", () => {
        expect(lead({ current: false, response: everything, block: "checking" })).toBe("block");
    });

    it("件数と、足りない置き場を返す", () => {
        expect(
            preflightLead({
                validation: {
                    current: true,
                    response: report({ outputs: [existing("overwrite"), existing("overwrite")] }),
                },
                errorCount: 0,
                warningCount: 0,
                block: null,
                startError: null,
            }),
        ).toEqual({ kind: "overwrite", count: 2 });
        expect(
            preflightLead({
                validation: { current: true, response: report({ short: true }) },
                errorCount: 0,
                warningCount: 0,
                block: "space",
                startError: null,
            }),
        ).toEqual({
            kind: "space",
            shortage: { path: "/data", neededBytes: 5000, availableBytes: 1000 },
        });
    });

    it("帯から移る先は、上書き・断られる出力は「書く」、エラーと空きは問題の一覧、ほかは主ボタン", () => {
        expect(leadSection({ kind: "overwrite", count: 1 })).toBe("writes");
        expect(leadSection({ kind: "refused", count: 1 })).toBe("writes");
        expect(leadSection({ kind: "errors", count: 1 })).toBe("issues");
        expect(leadSection({ kind: "warnings", count: 1 })).toBe("issues");
        expect(leadSection({ kind: "ready" })).toBe("run");
        expect(leadSection({ kind: "start_error" })).toBe("run");
    });
});

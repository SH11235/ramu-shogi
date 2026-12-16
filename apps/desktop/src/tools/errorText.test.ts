import { describe, expect, it } from "vitest";
import { createToolsApi, type ToolsErrorCode, type ToolsErrorPayload } from "./api";
import { errorText, stopFailedJobIds } from "./errorText";

/** 本物と同じ変換 (`{ code, message, detail }` → Error) を通した失敗を作る。 */
async function failure(payload: ToolsErrorPayload): Promise<unknown> {
    const api = createToolsApi({
        invoke: async () => {
            throw payload;
        },
        listen: async () => () => {},
    });
    return api.listTools().catch((reason: unknown) => reason);
}

const coded = (code: ToolsErrorCode, detail: string | null = null) =>
    failure({ code, message: `diagnostic of ${code}`, detail });

const valuesFailure = (arg: string, reason: string, message: string) =>
    coded("invalidValues", JSON.stringify({ arg, reason, message }));

const CODES: ToolsErrorCode[] = [
    "toolNotFound",
    "toolUnavailable",
    "validationFailed",
    "validationUnavailable",
    "overwriteNotConfirmed",
    "outputConflict",
    "outputInAppData",
    "nnueNotFound",
    "runnerUnavailable",
    "jobNotFound",
    "jobActive",
    "resumeUnavailable",
    "pathNotInJob",
    "jobsStillRunning",
    "jobRecordUnreadable",
    "notAMatchJob",
    "stopFailed",
    "appClosing",
    "outputNotSpecified",
    "io",
];

describe("errorText", () => {
    it.each(CODES)("%s は、開発者向けの診断でなく画面の文にする", async (code) => {
        const text = errorText(await coded(code, "/data/out.psv"));
        expect(text).not.toContain("diagnostic of");
        expect(text).toMatch(/[ぁ-ん]/);
    });

    it("記録を読めないジョブは、どの記録かを添える", async () => {
        expect(errorText(await coded("jobRecordUnreadable", "job-123"))).toContain("(job-123)");
    });

    it("パスを添える失敗は、そのパスを出す", async () => {
        expect(errorText(await coded("outputInAppData", "/app-data/tools/out"))).toBe(
            "アプリのデータ置き場の中は出力先にできません: /app-data/tools/out",
        );
        expect(errorText(await coded("outputConflict", "/data/out.psv"))).toContain(
            "/data/out.psv",
        );
        expect(errorText(await coded("overwriteNotConfirmed", "/data/out.psv"))).toContain(
            "/data/out.psv",
        );
    });

    it("相対パスの値は、どの引数を絶対パスにすればよいかを言う", async () => {
        const error = await valuesFailure("out_dir", "not_absolute", "runs/out");
        expect(errorText(error)).toBe("「--out-dir」は絶対パスで指定してください: runs/out");
        expect(errorText(error, { argLabel: () => "出力先" })).toBe(
            "「出力先」は絶対パスで指定してください: runs/out",
        );
    });

    it("値の誤りは理由ごとの文にする", async () => {
        expect(errorText(await valuesFailure("force", "not_allowed", "blocked"))).toBe(
            "「--force」は画面から指定できません。",
        );
        expect(errorText(await valuesFailure("engine", "engine_unresolved", "engine:x"))).toBe(
            "「--engine」のエンジンが見つかりません。エンジンの登録を確かめてください。",
        );
        expect(errorText(await valuesFailure("games", "wrong_type", "takes a single value"))).toBe(
            "「--games」の値を受け付けられません: takes a single value",
        );
    });

    it("形の合わない detail の invalidValues と、知らない code は、元の文を出す", async () => {
        expect(errorText(await coded("invalidValues", "not json"))).toBe(
            "diagnostic of invalidValues",
        );
        const unknownCode = await failure({
            code: "somethingNew" as ToolsErrorCode,
            message: "a new failure",
            detail: null,
        });
        expect(errorText(unknownCode)).toBe("a new failure");
    });

    it("command 以外の失敗は、そのままの文を出す", () => {
        expect(errorText(new Error("boom"))).toBe("boom");
        expect(errorText("plain")).toBe("plain");
    });
});

describe("stopFailedJobIds", () => {
    it("頼めなかったジョブの id を取り出す", async () => {
        expect(stopFailedJobIds(await coded("stopFailed", '["a","b"]'))).toEqual(["a", "b"]);
    });

    it("1 件の停止の失敗 (理由の文) と、ほかの失敗では null", async () => {
        expect(stopFailedJobIds(await coded("stopFailed", "the runner is gone"))).toBeNull();
        expect(stopFailedJobIds(await coded("io", '["a"]'))).toBeNull();
        expect(stopFailedJobIds(new Error("x"))).toBeNull();
    });
});

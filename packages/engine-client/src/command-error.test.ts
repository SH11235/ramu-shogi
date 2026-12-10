import { describe, expect, it } from "vitest";
import {
    engineCommandErrorCode,
    engineCommandErrorInfo,
    isEngineCommandError,
    toEngineCommandError,
} from "./command-error";

describe("toEngineCommandError", () => {
    it("コード付きのエラーを、文言を保ったままコードを持つ Error にする", () => {
        const error = toEngineCommandError({ code: "evaluatorInUse", message: "使用中" });
        expect(error).toBeInstanceOf(Error);
        expect(String(error)).toBe("使用中");
        expect(engineCommandErrorCode(error)).toBe("evaluatorInUse");
    });

    it("文に添える値 detail を保つ", () => {
        const error = toEngineCommandError({
            code: "processSpawnFailed",
            message: "Failed to spawn engine: not found",
            detail: "not found",
        });
        expect(engineCommandErrorInfo(error)).toEqual({
            code: "processSpawnFailed",
            detail: "not found",
        });
        expect(engineCommandErrorInfo(toEngineCommandError({ code: "usiTimeout" }))).toEqual({
            code: "usiTimeout",
        });
    });

    it("文字列や Error はそのまま返す", () => {
        const original = new Error("failed");
        expect(toEngineCommandError("failed")).toBe("failed");
        expect(toEngineCommandError(original)).toBe(original);
        expect(toEngineCommandError({ message: "no code" })).toEqual({ message: "no code" });
    });
});

describe("isEngineCommandError", () => {
    it("文言ではなくコードで判定する", () => {
        const renamed = toEngineCommandError({ code: "evaluatorInUse", message: "busy" });
        expect(isEngineCommandError(renamed, "evaluatorInUse")).toBe(true);
        expect(isEngineCommandError(renamed, "analysisSessionUnavailable")).toBe(false);
        expect(
            isEngineCommandError(
                new Error("内蔵エンジンが別の評価関数で使用中のため、評価関数を替えられません"),
                "evaluatorInUse",
            ),
        ).toBe(false);
    });

    it("cause に包まれたエラーのコードも見つける", () => {
        const inner = toEngineCommandError({ code: "evaluatorInUse", message: "busy" });
        const outer = new Error("No workers could be initialized", { cause: inner });
        expect(isEngineCommandError(outer, "evaluatorInUse")).toBe(true);
    });
});

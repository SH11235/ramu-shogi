import { describe, expect, it } from "vitest";
import { nnueDisplayText, nnueNamesOf } from "./nnueNames";
import { testNnue } from "./testSupport";

const names = nnueNamesOf([testNnue("8b1d77c4-base", { displayName: "base-1536.nnue" })]);

describe("nnueDisplayText", () => {
    it("登録のある評価関数のファイルのパスを、呼び名にする", () => {
        expect(nnueDisplayText("/app-data/nnue/8b1d77c4-base.nnue", names)).toBe("base-1536.nnue");
        expect(nnueDisplayText("C:\\Users\\a\\AppData\\nnue\\8b1d77c4-base.nnue", names)).toBe(
            "base-1536.nnue",
        );
        expect(nnueDisplayText("/app-data/nnue/8b1d77c4-base.progress", names)).toBe(
            "base-1536.nnue の進みの係数",
        );
    });

    it("USI オプションの中のパスも置き換え、名前と番号は残す", () => {
        expect(nnueDisplayText("EvalFile=/app-data/nnue/8b1d77c4-base.nnue", names)).toBe(
            "EvalFile=base-1536.nnue",
        );
        expect(nnueDisplayText("0:EvalFile=/app-data/nnue/8b1d77c4-base.nnue", names)).toBe(
            "0:EvalFile=base-1536.nnue",
        );
        expect(
            nnueDisplayText("1:LS_PROGRESS_COEFF=/app-data/nnue/8b1d77c4-base.progress", names),
        ).toBe("1:LS_PROGRESS_COEFF=base-1536.nnue の進みの係数");
    });

    it("登録に無い評価関数は、内部の名前を出さずに「見つからない」と言う", () => {
        expect(nnueDisplayText("/app-data/nnue/0f3a9c1e-gone.nnue", names)).toBe(
            "(見つからない評価関数)",
        );
    });

    it("評価関数の置き場でないパスと、パスでない値はそのまま (null)", () => {
        expect(nnueDisplayText("/data/shogi/teachers/gated.psv", names)).toBeNull();
        expect(nnueDisplayText("/home/me/models/suisho5.nnue", names)).toBeNull();
        expect(nnueDisplayText("Threads=4", names)).toBeNull();
        expect(nnueDisplayText("", names)).toBeNull();
    });
});

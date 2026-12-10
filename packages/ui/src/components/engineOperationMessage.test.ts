import { toEngineCommandError } from "@shogi/engine-client";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
    engineErrorText,
    formatEngineErrorMessage,
    formatEngineOperationError,
} from "./engineOperationMessage";

const spawnFailed = {
    code: "processSpawnFailed",
    message: "Failed to spawn engine: not found",
    detail: "not found",
};

describe("engineErrorText", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("コード付きの失敗は、表示言語の文に診断を添える", async () => {
        const error = toEngineCommandError(spawnFailed);
        expect(engineErrorText(error)).toBe("プロセスの起動に失敗しました: not found");
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(engineErrorText(error)).toBe("Failed to start the process: not found");
        setActiveTranslator(createTranslator("zh-CN", await loadCatalog("zh-CN")));
        expect(engineErrorText(error)).not.toMatch(/[ぁ-ん]/);
    });

    it("invoke を直に呼んだ失敗 (コード付きのオブジェクト) も訳す", () => {
        expect(engineErrorText({ code: "csaLoginIncorrect", message: "login failed" })).toBe(
            "ログインできませんでした。ユーザーIDとパスワードを確認してください。",
        );
    });

    it("cause に包まれた失敗のコードも読む", () => {
        const inner = toEngineCommandError({ code: "usiTimeout", message: "timeout" });
        expect(engineErrorText(new Error("wrapped", { cause: inner }))).toBe(
            "エンジンが応答しません（USIタイムアウト）",
        );
    });

    it("知らないコードとコードの無い失敗は、診断の文を返す", () => {
        expect(engineErrorText({ code: "futureCode", message: "future" })).toBe("future");
        expect(engineErrorText(new Error("plain"))).toBe("plain");
        expect(engineErrorText("text")).toBe("text");
        expect(engineErrorText(new Error("plain"), "fallback")).toBe("fallback");
    });
});

describe("formatEngineOperationError", () => {
    it("コード付きの失敗を訳し、それ以外は従来どおり文字列にする", () => {
        expect(formatEngineOperationError(toEngineCommandError(spawnFailed))).toBe(
            "プロセスの起動に失敗しました: not found",
        );
        expect(formatEngineOperationError(new Error("plain"))).toBe("Error: plain");
    });
});

describe("formatEngineErrorMessage", () => {
    it("外部エンジンのプロセスの終了は、コードから文を引く", () => {
        expect(formatEngineErrorMessage("Engine process exited", "ENGINE_PROCESS_EXITED")).toBe(
            "エンジンプロセスが予期せず終了しました",
        );
        expect(formatEngineErrorMessage("other")).toBe("other");
    });
});

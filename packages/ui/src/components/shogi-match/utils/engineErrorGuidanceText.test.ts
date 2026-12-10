import { getEngineErrorInfo } from "@shogi/engine-client";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { afterEach, describe, expect, it } from "vitest";
import { engineErrorGuidanceText } from "./engineErrorGuidanceText";

describe("engineErrorGuidanceText", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("エラーのコードに対応する案内を表示言語で引く", async () => {
        const { kind } = getEngineErrorInfo("WASM_NETWORK_ERROR");
        expect(engineErrorGuidanceText(kind)).toEqual({
            message: "エンジンの読み込みに失敗しました",
            causes: ["ネットワーク接続が不安定", "サーバーに一時的な問題が発生"],
            solutions: [
                "ネットワーク接続を確認してください",
                "しばらく待ってから再試行してください",
            ],
        });

        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(engineErrorGuidanceText(kind).message).toBe("Failed to load the engine");
    });

    it.each(["zh-CN", "zh-TW", "en"] as const)("%s では案内に仮名を含まない", async (locale) => {
        setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
        for (const code of [undefined, "WASM_MEMORY_ERROR", "ENGINE_ERROR_STATE"] as const) {
            const text = engineErrorGuidanceText(getEngineErrorInfo(code).kind);
            expect([text.message, ...text.causes, ...text.solutions].join()).not.toMatch(
                /[ぁ-んァ-ン]/,
            );
        }
    });
});

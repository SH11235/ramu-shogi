import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import type { PlayRecord } from "@shogi/ui/record/play";
import { afterEach, describe, expect, it } from "vitest";
import { localGameResult } from "./localGameText";

const record = (winner: "sente" | "gote"): PlayRecord =>
    ({
        moves: [],
        sides: { sente: { role: "human" }, gote: { role: "engine" } },
        players: { sente: "", gote: "" },
        nnue: {
            sente: { presetKey: null, nnueId: null },
            gote: { presetKey: null, nnueId: null },
        },
        result: { winner, reason: { kind: "resignation" } },
    }) as unknown as PlayRecord;

describe("localGameResult", () => {
    afterEach(installSourceTranslatorForTests);

    it("自分が勝った対局は、勝った側の名前と動詞の形が合う文にする", async () => {
        expect(localGameResult(record("sente"))).toBe("あなた 勝ち (投了)");
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(localGameResult(record("sente"))).toMatch(/^You win \(/);
        expect(localGameResult(record("gote"))).toMatch(/ wins \(/);
    });
});

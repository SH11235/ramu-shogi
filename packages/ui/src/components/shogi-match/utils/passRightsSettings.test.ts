import { describe, expect, it } from "vitest";
import { DEFAULT_PASS_RIGHTS_SETTINGS } from "../types";
import {
    buildPassRightsOptionForLegalMoves,
    isSamePassRightsSettings,
    normalizePassRightsSettings,
} from "./passRightsSettings";

const disabled = { enabled: false, senteInitialCount: 2, goteInitialCount: 2 };

describe("buildPassRightsOptionForLegalMoves", () => {
    it("設定が有効なら、設定の初期値を渡す", () => {
        expect(
            buildPassRightsOptionForLegalMoves(
                { enabled: true, senteInitialCount: 3, goteInitialCount: 1 },
                ["7g7f"],
            ),
        ).toEqual({ passRights: { sente: 3, gote: 1 } });
    });

    it("設定が無効でパスも無ければ、何も渡さない", () => {
        expect(buildPassRightsOptionForLegalMoves(disabled, ["7g7f", "3c3d"])).toEqual({});
    });

    it("設定が無効で棋譜にパスがあれば、各側が使った回数 + 1 を渡す", () => {
        expect(buildPassRightsOptionForLegalMoves(disabled, ["pass", "3c3d", "PASS"])).toEqual({
            passRights: { sente: 3, gote: 1 },
        });
    });

    it("後手番から始まる局面では、最初の手を後手の手として数える", () => {
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 w - 1";
        for (const startSfen of [sfen, `sfen ${sfen}`]) {
            expect(
                buildPassRightsOptionForLegalMoves(disabled, ["pass", "5i5h", "pass"], startSfen),
            ).toEqual({ passRights: { sente: 1, gote: 3 } });
        }
    });
});

describe("normalizePassRightsSettings", () => {
    const current = { enabled: true, senteInitialCount: 3, goteInitialCount: 1 };

    it("知らない項目が残った保存値も読め、書き直しが要る違いとは数えない", () => {
        const stored = { ...current, confirmDialogThresholdMs: 10_000 };
        const read = normalizePassRightsSettings(stored, DEFAULT_PASS_RIGHTS_SETTINGS);
        expect(read).toEqual(current);
        expect(isSamePassRightsSettings(read, stored)).toBe(true);
    });

    it("使えない値だけを既定値で補う", () => {
        const broken = { enabled: true, senteInitialCount: -1, goteInitialCount: "2" };
        expect(
            normalizePassRightsSettings(
                broken as unknown as typeof current,
                DEFAULT_PASS_RIGHTS_SETTINGS,
            ),
        ).toEqual({ enabled: true, senteInitialCount: 2, goteInitialCount: 2 });
    });
});

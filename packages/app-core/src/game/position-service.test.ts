import { describe, expect, it, vi } from "vitest";
import { createInitialPositionState } from "./board";
import { validatePositionLine } from "./position-service";

describe("validatePositionLine", () => {
    const sfen = "startpos";
    const moves = ["7g7f", "pass"];
    const options = { passRights: { sente: 1, gote: 1 } };

    it("盤面を組み立てない検証専用の口にパス権も渡す", async () => {
        const replayMovesStrict = vi.fn();
        const validateMovesStrict = vi.fn().mockResolvedValue({ appliedCount: 2 });
        await expect(
            validatePositionLine({ replayMovesStrict, validateMovesStrict }, sfen, moves, options),
        ).resolves.toEqual({ appliedCount: 2 });
        expect(validateMovesStrict).toHaveBeenCalledExactlyOnceWith(sfen, moves, options);
        expect(replayMovesStrict).not.toHaveBeenCalled();
    });

    it("検証できない局面を従来の再生でやり直さない", async () => {
        const replayMovesStrict = vi.fn();
        const validateMovesStrict = vi.fn().mockRejectedValue(new Error("bad SFEN"));
        await expect(
            validatePositionLine({ replayMovesStrict, validateMovesStrict }, sfen, moves, options),
        ).rejects.toThrow("bad SFEN");
        expect(replayMovesStrict).not.toHaveBeenCalled();
    });

    it("検証専用の口のない実装では再生結果から手数と反則だけを読む", async () => {
        const replayMovesStrict = vi.fn().mockResolvedValue({
            applied: ["7g7f"],
            lastPly: 0,
            position: createInitialPositionState(),
            error: "illegal move: pass",
        });
        await expect(
            validatePositionLine({ replayMovesStrict }, sfen, moves, options),
        ).resolves.toEqual({ appliedCount: 1, error: "illegal move: pass" });
        expect(replayMovesStrict).toHaveBeenCalledExactlyOnceWith(sfen, moves, options);
    });
});

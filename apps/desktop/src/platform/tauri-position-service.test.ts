import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { createTauriPositionService } from "./tauri-position-service";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("createTauriPositionService", () => {
    it("盤面なしの検証に指定のパス権を渡し、IPC の null を省略値として扱う", async () => {
        vi.mocked(invoke).mockResolvedValueOnce({ appliedCount: 2, error: null });
        const service = createTauriPositionService();
        const moves = ["7g7f", "pass"];
        const passRights = { sente: 1, gote: 1 };
        await expect(
            service.validateMovesStrict?.("startpos", moves, { passRights }),
        ).resolves.toEqual({ appliedCount: 2, error: undefined });
        expect(invoke).toHaveBeenCalledExactlyOnceWith("engine_validate_moves_strict", {
            sfen: "startpos",
            moves,
            passRights,
        });
    });
});

import { describe, expect, it, vi } from "vitest";
import { useMatchMoves } from "./useMatchMoves";

describe("対局中の待った", () => {
    it.each([false, true])(
        "エンジンを準備してから、続いている対局だけを戻す（終局 %s）",
        async (ended) => {
            let finishPreparation!: (ready: boolean) => void;
            const prepare = vi.fn(
                () =>
                    new Promise<boolean>((resolve) => {
                        finishPreparation = resolve;
                    }),
            );
            const matchEndedRef = { current: false };
            const moveProcessingRef = { current: false };
            const goBack = vi.fn();
            const truncate = vi.fn();
            const updateClocksForNextTurn = vi.fn();
            const { handleUndo } = useMatchMoves({
                moveProcessingRef,
                matchEndedRef,
                positionRef: { current: { turn: "gote" } },
                turnStartTimeRef: { current: 0 },
                stopAllEnginesRef: { current: async () => {} },
                prepareEnginesRef: { current: prepare },
                handleMoveFromEngineRef: { current: () => {} },
                isPlayScreen: true,
                playStartPly: 0,
                sides: { sente: { role: "engine" }, gote: { role: "human" } },
                moves: ["7g7f", "3c3d", "2g2f"],
                navigation: { goBack, truncate },
                stopTicking: vi.fn(),
                updateClocksForNextTurn,
            } as unknown as Parameters<typeof useMatchMoves>[0]);

            const undo = handleUndo();
            await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
            expect(goBack).not.toHaveBeenCalled();
            expect(updateClocksForNextTurn).not.toHaveBeenCalled();
            matchEndedRef.current = ended;
            finishPreparation(true);
            await undo;
            expect(goBack).toHaveBeenCalledTimes(ended ? 0 : 2);
            expect(truncate).toHaveBeenCalledTimes(ended ? 0 : 1);
            expect(updateClocksForNextTurn).toHaveBeenCalledTimes(ended ? 0 : 1);
            expect(moveProcessingRef.current).toBe(false);
        },
    );
});

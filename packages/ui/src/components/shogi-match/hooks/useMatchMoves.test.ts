import { createEmptyHands, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useKifuNavigation } from "./useKifuNavigation";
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
                isPausedRef: { current: false },
                handleMoveFromEngineRef: { current: () => {} },
                isPlayScreen: true,
                playStartPly: 0,
                sides: { sente: { role: "engine" }, gote: { role: "human" } },
                moves: ["7g7f", "3c3d", "2g2f"],
                navigation: { goBack, truncate },
                stopTicking: vi.fn(),
                updateClocksForNextTurn,
                setSelection: vi.fn(),
                setPromotionSelection: vi.fn(),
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

    function undoSetup({
        turn,
        sides,
        moves,
        ready = true,
        paused = false,
    }: {
        turn: "sente" | "gote";
        sides: Record<"sente" | "gote", { role: "human" | "engine" }>;
        moves: string[];
        ready?: boolean;
        paused?: boolean;
    }) {
        const goBack = vi.fn();
        const setMessage = vi.fn();
        const setIsPaused = vi.fn();
        const setSelection = vi.fn();
        const setPromotionSelection = vi.fn();
        const options = {
            moveProcessingRef: { current: false },
            matchEndedRef: { current: false },
            positionRef: { current: { turn } },
            turnStartTimeRef: { current: 0 },
            stopAllEnginesRef: { current: async () => {} },
            prepareEnginesRef: { current: async () => ready },
            isPausedRef: { current: paused },
            handleMoveFromEngineRef: { current: () => {} },
            isPlayScreen: true,
            playStartPly: 0,
            sides,
            moves,
            navigation: { goBack, truncate: vi.fn() },
            stopTicking: vi.fn(),
            updateClocksForNextTurn: vi.fn(),
            setMessage,
            setIsPaused,
            setIsMatchRunning: vi.fn(),
            setSelection,
            setPromotionSelection,
        } as unknown as Parameters<typeof useMatchMoves>[0];
        return {
            options,
            goBack,
            setMessage,
            setIsPaused,
            setSelection,
            setPromotionSelection,
        };
    }
    const human = { role: "human" as const };
    const engine = { role: "engine" as const };

    it.each([
        ["AI が考えている間は、いま指した 1 手", "gote", engine, ["7g7f"], 1],
        ["AI が考えている間は、2 手目以降でも 1 手", "gote", engine, ["7g7f", "3c3d", "2g2f"], 1],
        ["自分の番では、AI の手と合わせて 2 手", "sente", engine, ["7g7f", "3c3d"], 2],
        ["人 対 人では 1 手", "sente", human, ["7g7f", "3c3d"], 1],
    ] as const)("%s戻す", async (_, turn, gote, moves, count) => {
        const t = undoSetup({ turn, sides: { sente: human, gote }, moves: [...moves] });
        await useMatchMoves(t.options).handleUndo();
        expect(t.goBack).toHaveBeenCalledTimes(count);
    });

    it.each([false, true])(
        "エンジンの準備が済まないとき、一時停止を押したのでなければ失敗を知らせる（一時停止 %s）",
        async (paused) => {
            const t = undoSetup({
                turn: "sente",
                sides: { sente: human, gote: engine },
                moves: ["7g7f", "3c3d"],
                ready: false,
                paused,
            });
            await useMatchMoves(t.options).handleUndo();
            expect(t.goBack).toHaveBeenCalledTimes(2);
            expect(t.setMessage.mock.calls.some(([message]) => message?.type === "error")).toBe(
                !paused,
            );
        },
    );

    it("エンジンが止まるのを待たずに、駒の選択と成りの選択をやめる", async () => {
        const t = undoSetup({
            turn: "sente",
            sides: { sente: human, gote: engine },
            moves: ["7g7f", "3c3d"],
        });
        let stopEngines!: () => void;
        t.options.stopAllEnginesRef.current = () =>
            new Promise((resolve) => {
                stopEngines = resolve;
            });
        const undo = useMatchMoves(t.options).handleUndo();
        expect(t.setSelection).toHaveBeenCalledWith(null);
        expect(t.setPromotionSelection).toHaveBeenCalledWith(null);
        stopEngines();
        await undo;
    });
});

describe("パスの待った", () => {
    const human = { role: "human" as const };
    const engine = { role: "engine" as const };

    it.each([
        ["AI が考えている間", engine, [], { sente: 1, gote: 2 }],
        ["AI がパスを返した後", engine, ["pass"], { sente: 1, gote: 1 }],
        ["人 対 人でパスした直後", human, [], { sente: 1, gote: 2 }],
    ] as const)("%sでも、手番とパス権の残りがパスの前に戻る", async (_, gote, replies, after) => {
        const start = {
            board: {},
            hands: createEmptyHands(),
            turn: "sente",
            ply: 1,
            passRights: { sente: 2, gote: 2 },
        } as unknown as PositionState;
        const positionRef = { current: start };
        const handleMoveFromEngineRef = { current: (_move: string) => {} };
        const settled = { current: async () => {} };
        const noop = vi.fn();
        const { result } = renderHook(() => {
            const navigation = useKifuNavigation({
                initialPosition: start,
                initialSfen: "startpos",
                onPositionChange: (position) => {
                    positionRef.current = position;
                },
            });
            const moves = navigation.getMovesArray();
            const matchMoves = useMatchMoves({
                moveProcessingRef: { current: false },
                matchEndedRef: { current: false },
                positionRef,
                turnStartTimeRef: { current: 0 },
                stopAllEnginesRef: settled,
                prepareEnginesRef: { current: async () => true },
                isPausedRef: { current: false },
                handleMoveFromEngineRef,
                isPlayScreen: true,
                playStartPly: 0,
                sides: { sente: human, gote },
                startSfen: "startpos",
                moves,
                navigation,
                passRightsSettings: { enabled: true, senteInitialCount: 2, goteInitialCount: 2 },
                passRights: { getPassRightsOption: () => ({}) },
                fetchLegalMoves: noop,
                legalCache: { getOrResolve: async () => new Set(["pass"]) },
                clearLegalCache: noop,
                stopTicking: noop,
                updateClocksForNextTurn: noop,
                endIfFlaggedBeforeMove: () => false,
                setLastMove: noop,
                setSelection: noop,
                setPromotionSelection: noop,
                setMessage: noop,
                playMoveSound: noop,
                getPendingSearchStats: noop,
                deletePendingSearchStats: noop,
            } as unknown as Parameters<typeof useMatchMoves>[0]);
            return { ...matchMoves, moves };
        });

        await act(() => result.current.handlePassMove());
        for (const reply of replies) act(() => handleMoveFromEngineRef.current(reply));
        expect(result.current.moves).toEqual(["pass", ...replies]);
        expect(positionRef.current.passRights).toEqual(after);

        await act(() => result.current.handleUndo());
        expect(result.current.moves).toEqual([]);
        expect(positionRef.current).toMatchObject({
            turn: "sente",
            passRights: { sente: 2, gote: 2 },
        });
    });
});

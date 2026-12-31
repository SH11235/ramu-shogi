import { createEmptyHands, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SideSetting } from "../types";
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
                lastPassAtRef: { current: 0 },
                stopAllEnginesRef: { current: async () => {} },
                prepareEnginesRef: { current: prepare },
                isPausedRef: { current: false },
                handleMoveFromEngineRef: { current: () => {} },
                isPlayScreen: true,
                matchStartPly: 0,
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
            lastPassAtRef: { current: 0 },
            stopAllEnginesRef: { current: async () => {} },
            prepareEnginesRef: { current: async () => ready },
            isPausedRef: { current: paused },
            handleMoveFromEngineRef: { current: () => {} },
            isPlayScreen: true,
            matchStartPly: 0,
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

    it.each([
        ["人 対 人", "sente", human, 1],
        ["AI が考えている間", "gote", engine, 1],
        ["AI が指した後", "sente", engine, 2],
    ] as const)("対局画面でなくても、%sの待ったで戻す手数は同じ", async (_, turn, gote, count) => {
        const t = undoSetup({
            turn,
            sides: { sente: human, gote },
            moves: ["7g7f", "3c3d", "2g2f"],
        });
        t.options.isPlayScreen = false;
        await useMatchMoves(t.options).handleUndo();
        expect(t.goBack).toHaveBeenCalledTimes(count);
    });

    it("対局を始める前の棋譜の手は、対局画面でなくても戻さない", async () => {
        const t = undoSetup({
            turn: "gote",
            sides: { sente: human, gote: engine },
            moves: ["7g7f"],
        });
        t.options.isPlayScreen = false;
        t.options.matchStartPly = 1;
        await useMatchMoves(t.options).handleUndo();
        expect(t.goBack).not.toHaveBeenCalled();
        expect(t.options.stopTicking).not.toHaveBeenCalled();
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
        const lastPassAtRef = { current: 0 };
        const updateClocksForNextTurn = vi.fn();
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
                lastPassAtRef,
                stopAllEnginesRef: settled,
                prepareEnginesRef: { current: async () => true },
                isPausedRef: { current: false },
                handleMoveFromEngineRef,
                isPlayScreen: true,
                matchStartPly: 0,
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
                updateClocksForNextTurn,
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
        // 人 対 人で続けて押しても、相手のパスにはしない。
        if (gote === human) await act(() => result.current.handlePassMove());
        for (const reply of replies) act(() => handleMoveFromEngineRef.current(reply));
        expect(result.current.moves).toEqual(["pass", ...replies]);
        expect(positionRef.current.passRights).toEqual(after);

        await act(() => result.current.handleUndo());
        expect(result.current.moves).toEqual([]);
        expect(positionRef.current).toMatchObject({
            turn: "sente",
            passRights: { sente: 2, gote: 2 },
        });
        expect(lastPassAtRef.current).toBe(0);
        expect(updateClocksForNextTurn).toHaveBeenLastCalledWith("sente", {
            undone: { sente: 1, gote: replies.length },
        });
    });
});

describe("パスを受け付けないとき", () => {
    const human = { role: "human" as const };
    const engine = { role: "engine" as const };
    const setup = ({
        gote = human,
        turn = "gote",
        moves = [],
        elapsedMs = 60_000,
        reason,
    }: {
        gote?: SideSetting;
        turn?: "sente" | "gote";
        moves?: string[];
        elapsedMs?: number;
        reason?: string;
    }) => {
        const noop = vi.fn();
        const setMessage = vi.fn();
        const addMove = vi.fn();
        const lastPassAtRef = { current: Date.now() - elapsedMs };
        const { handlePassMove } = useMatchMoves({
            moveProcessingRef: { current: false },
            matchEndedRef: { current: false },
            positionRef: {
                current: {
                    board: {},
                    hands: createEmptyHands(),
                    turn,
                    ply: 1,
                    passRights: { sente: 1, gote: 1 },
                },
            },
            // 再開や待ったの直後でも、手番の始まりの時刻では二度押しとみなさない。
            turnStartTimeRef: { current: Date.now() },
            lastPassAtRef,
            handleMoveFromEngineRef: { current: noop },
            sides: { sente: human, gote },
            startSfen: "startpos",
            moves,
            matchStartPly: 0,
            navigation: { addMove },
            passRightsSettings: { enabled: true, senteInitialCount: 2, goteInitialCount: 1 },
            passRights: { getPassRightsOption: () => ({}), passButtonDisabledReason: reason },
            legalCache: { getOrResolve: async () => new Set(["pass"]) },
            clearLegalCache: noop,
            updateClocksForNextTurn: noop,
            endIfFlaggedBeforeMove: () => false,
            setLastMove: noop,
            setSelection: noop,
            setMessage,
            playMoveSound: noop,
        } as unknown as Parameters<typeof useMatchMoves>[0]);
        return { handlePassMove, addMove, setMessage };
    };

    it.each([
        ["no-rights", "パス権がありません"],
        ["in-check", "王手されているためパスできません"],
        ["not-your-turn", "あなたの手番ではありません"],
    ])("押せない理由を知らせて、指さない（%s）", async (reason, text) => {
        const t = setup({ reason });
        await t.handlePassMove();
        expect(t.setMessage).toHaveBeenCalledWith({
            text,
            type: "error",
            code: "passRefused",
        });
        expect(t.addMove).not.toHaveBeenCalled();
    });

    it.each([
        ["人 対 人で相手がパスした直後は、二度押しとみなして指さない", human, "gote", 200, 0],
        ["人 対 人でも、間を置けば続けてパスできる", human, "gote", 1_000, 1],
        ["AI がパスを返した直後は、すぐパスできる", engine, "sente", 200, 1],
    ] as const)("%s", async (_, gote, turn, elapsedMs, count) => {
        const t = setup({ gote, turn, moves: ["pass"], elapsedMs });
        await t.handlePassMove();
        expect(t.addMove).toHaveBeenCalledTimes(count);
        expect(t.setMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
    });
});

import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { useGameControls } from "./useGameControls";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import { usePlayScreen } from "./usePlayScreen";

function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

/** 一時停止中の対局の画面を、本物の開始・やめる処理でつないで描く。 */
function renderPausedMatch() {
    const position: PositionState = {
        board: createInitialBoard(),
        hands: createEmptyHands(),
        turn: "sente",
        ply: 1,
    };
    const positionRef = { current: position };
    const navigation = {
        state: { currentPly: 0 },
        tree: { nodes: new Map() },
        reset: vi.fn(),
    } as unknown as UseKifuNavigationResult;
    const sides = {
        sente: { role: "human" as const },
        gote: { role: "engine" as const, engineId: "builtin" },
    };
    const engines = deferred<boolean>();
    const startTicking = vi.fn();
    const stopAllEngines = vi.fn(async () => {});
    const handleResetToStartpos = vi.fn(async () => {});
    const matchEndedRef = { current: false };
    const hook = renderHook(() => {
        const [isPaused, setIsPaused] = useState(true);
        const [isMatchRunning, setIsMatchRunning] = useState(false);
        const playPhase = isMatchRunning ? "playing" : isPaused ? "paused" : "setup";
        const controls = useGameControls({
            positionRef,
            navigation,
            isMatchRunning,
            isPaused,
            isEditMode: false,
            positionReady: true,
            startSfen: "startpos",
            passRightsSettings: { enabled: false, senteInitialCount: 0, goteInitialCount: 0 },
            sides,
            engineOptions: [],
            senteNnueSelection: { presetKey: null, nnueId: null },
            goteNnueSelection: { presetKey: null, nnueId: null },
            matchEndedRef,
            turnStartTimeRef: { current: 0 },
            stopTicking: vi.fn(),
            startTicking,
            resetClocks: vi.fn(),
            stopAllEngines,
            prepareEngines: () => engines.promise,
            ensureMatchNnue: async () => true,
            clearLegalCache: vi.fn(),
            refreshStartSfen: async () => "startpos",
            setIsMatchRunning,
            setIsPaused,
            setIsEditMode: vi.fn(),
            setMatchStartPly: vi.fn(),
            setPosition: vi.fn(),
            setBasePosition: vi.fn(),
            setInitialBoard: vi.fn(),
            setStartSfen: vi.fn(),
            setPositionReady: vi.fn(),
            setLastMove: vi.fn(),
            setSelection: vi.fn(),
            setMessage: vi.fn(),
            setLastAddedBranchInfo: vi.fn(),
            setGameResult: vi.fn(),
            setShowResultDialog: vi.fn(),
            setEditFromSquare: vi.fn(),
            setEditPromoted: vi.fn(),
            setEditOwner: vi.fn(),
            setEditPieceType: vi.fn(),
        } as unknown as Parameters<typeof useGameControls>[0]);
        const play = usePlayScreen({
            isPlayScreen: true,
            playPhase,
            liveSearch: null,
            message: null,
            setMessage: vi.fn(),
            setSelection: vi.fn(),
            setPromotionSelection: vi.fn(),
            position,
            positionRef,
            positionReady: true,
            startSfen: "startpos",
            moves: [],
            navigation,
            isMatchRunning,
            isPaused,
            setIsPaused,
            isEditMode: false,
            editAllowed: false,
            setPositionEditOpen: vi.fn(),
            matchStartPly: 0,
            setMatchStartPly: vi.fn(),
            gameResult: null,
            setGameResult: vi.fn(),
            showResultDialog: false,
            setShowResultDialog: vi.fn(),
            matchEndedRef,
            sides,
            timeSettings: {},
            engineOptions: [],
            senteNnueSelection: { presetKey: null, nnueId: null },
            goteNnueSelection: { presetKey: null, nnueId: null },
            presetConfigs: [],
            nnueList: [],
            playHint: { status: { phase: "idle", ply: null }, reset: vi.fn() },
            hintMultiPv: 1,
            setHintMultiPv: vi.fn(),
            stopAllEngines,
            resumeAutoPlay: controls.resumeAutoPlay,
            cancelPendingStart: controls.cancelPendingStart,
            handleResetToStartpos,
            handleEnterEditMode: vi.fn(async () => {}),
            handleStartReview: controls.handleStartReview,
            applyEditedPosition: vi.fn(),
            importSfen: vi.fn(async () => {}),
            recorder: {},
        } as unknown as Parameters<typeof usePlayScreen>[0]);
        return { play, playPhase };
    });
    return { hook, engines, startTicking, stopAllEngines, handleResetToStartpos };
}

describe("一時停止からの再開中に対局をやめる", () => {
    it.each([false, true])(
        "やめる確認をキャンセルした後だけ再開する（キャンセルが初期化より先: %s）",
        async (cancelFirst) => {
            const c = renderPausedMatch();
            await act(async () => {
                c.hook.result.current.play?.startMatch();
                c.hook.result.current.play?.setQuitConfirmOpen(true);
            });

            if (cancelFirst) act(() => c.hook.result.current.play?.setQuitConfirmOpen(false));
            expect(c.startTicking).not.toHaveBeenCalled();
            await act(async () => c.engines.resolve(true));
            if (!cancelFirst) {
                expect(c.hook.result.current.playPhase).toBe("paused");
                expect(c.hook.result.current.play?.quitConfirmOpen).toBe(true);
                expect(c.startTicking).not.toHaveBeenCalled();
                await act(async () => c.hook.result.current.play?.setQuitConfirmOpen(false));
            }
            expect(c.hook.result.current.playPhase).toBe("playing");
            expect(c.startTicking).toHaveBeenCalledExactlyOnceWith("sente");
        },
    );

    it("初期化が済んでから確認のやめるを押しても再開しない", async () => {
        const c = renderPausedMatch();
        await act(async () => {
            c.hook.result.current.play?.startMatch();
            c.hook.result.current.play?.setQuitConfirmOpen(true);
        });
        await act(async () => c.engines.resolve(true));
        expect(c.hook.result.current.playPhase).toBe("paused");
        await act(async () => c.hook.result.current.play?.newGame());
        expect(c.startTicking).not.toHaveBeenCalled();
        expect(c.hook.result.current.playPhase).toBe("setup");
        expect(c.hook.result.current.play?.busy).toBe(false);
    });

    it("エンジンの初期化を待たずに設定の画面へ切り替え、盤を戻すまで開始を押せない", async () => {
        const c = renderPausedMatch();
        await act(async () => {
            c.hook.result.current.play?.startMatch();
        });
        await act(async () => {
            c.hook.result.current.play?.newGame();
            await Promise.resolve();
        });
        expect(c.hook.result.current.playPhase).toBe("setup");
        expect(c.hook.result.current.play?.busy).toBe(true);
        expect(c.stopAllEngines).toHaveBeenCalled();
        expect(c.handleResetToStartpos).not.toHaveBeenCalled();

        // 遅れて初期化が終わっても、やめた対局の時計は動かさない。
        await act(async () => {
            c.engines.resolve(true);
            await c.engines.promise;
        });
        await act(async () => {
            await Promise.resolve();
        });
        expect(c.startTicking).not.toHaveBeenCalled();
        expect(c.hook.result.current.playPhase).toBe("setup");
        expect(c.handleResetToStartpos).toHaveBeenCalled();
        expect(c.hook.result.current.play?.busy).toBe(false);
    });

    it("やめるの確認を開いている間は、ダウンロードの確認を待たせる印を立て、設定の画面へ移ったら下ろす", async () => {
        const c = renderPausedMatch();
        act(() => c.hook.result.current.play?.setQuitConfirmOpen(true));
        expect(c.hook.result.current.play?.quitConfirmOpen).toBe(true);
        await act(async () => {
            c.hook.result.current.play?.newGame();
            await Promise.resolve();
        });
        expect(c.hook.result.current.play?.quitConfirmOpen).toBe(false);
    });
});

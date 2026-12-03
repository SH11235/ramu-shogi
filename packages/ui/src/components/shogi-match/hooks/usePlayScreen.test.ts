import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import { usePlayScreen } from "./usePlayScreen";

function deferred() {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

function renderPlayScreen() {
    const position: PositionState = {
        board: createInitialBoard(),
        hands: createEmptyHands(),
        turn: "sente",
        ply: 1,
    };
    const imported = deferred();
    const reset = deferred();
    const options = {
        isPlayScreen: true,
        playPhase: "setup",
        liveSearch: null,
        message: null,
        setMessage: vi.fn(),
        setSelection: vi.fn(),
        setPromotionSelection: vi.fn(),
        position,
        positionRef: { current: position },
        positionReady: true,
        startSfen: "startpos",
        moves: [],
        navigation: { tree: { nodes: new Map() } } as unknown as UseKifuNavigationResult,
        isMatchRunning: false,
        isPaused: false,
        setIsPaused: vi.fn(),
        isEditMode: false,
        editAllowed: true,
        setPositionEditOpen: vi.fn(),
        playStartPly: 0,
        setPlayStartPly: vi.fn(),
        gameResult: null,
        setGameResult: vi.fn(),
        showResultDialog: false,
        setShowResultDialog: vi.fn(),
        matchEndedRef: { current: false },
        sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
        timeSettings: {},
        engineOptions: [],
        senteNnueSelection: { presetKey: null, nnueId: null },
        goteNnueSelection: { presetKey: null, nnueId: null },
        presetConfigs: [],
        nnueList: [],
        playHint: { status: { phase: "idle", ply: null }, reset: vi.fn() },
        hintMultiPv: 1,
        setHintMultiPv: vi.fn(),
        stopAllEngines: vi.fn(async () => {}),
        resumeAutoPlay: vi.fn(async () => {}),
        cancelPendingStart: vi.fn(async () => {}),
        handleResetToStartpos: vi.fn(() => reset.promise),
        handleEnterEditMode: vi.fn(async () => {}),
        handleStartReview: vi.fn(async () => {}),
        applyEditedPosition: vi.fn(),
        importSfen: vi.fn(() => imported.promise),
    } as unknown as Parameters<typeof usePlayScreen>[0];
    const hook = renderHook(() => usePlayScreen(options));
    return { hook, imported, reset };
}

describe("usePlayScreen の開始ボタンの待ちの理由", () => {
    it("駒落ちなどの開始局面を選ぶと、読み込みが済むまで「読み込み中」で押せない", async () => {
        const { hook, imported } = renderPlayScreen();
        expect(hook.result.current?.busy).toBe(false);
        act(() => hook.result.current?.loadStartPosition("sfen lnsgkgsnl/9/9/9/9/9/9/9/9 b - 1"));
        expect(hook.result.current?.busy).toBe(true);
        expect(hook.result.current?.busyReason).toBe("loading");
        await act(async () => {
            imported.resolve();
            await imported.promise;
        });
        expect(hook.result.current?.busy).toBe(false);
        expect(hook.result.current?.busyReason).toBeNull();
    });

    it("平手に戻すときも「読み込み中」と出す", async () => {
        const { hook, reset } = renderPlayScreen();
        act(() => hook.result.current?.resetToStartpos());
        expect(hook.result.current?.busyReason).toBe("loading");
        await act(async () => {
            reset.resolve();
            await reset.promise;
        });
        expect(hook.result.current?.busy).toBe(false);
    });

    it("終局後に設定の画面へ戻している間は「並べ直し」と出す", async () => {
        const { hook, reset } = renderPlayScreen();
        act(() => hook.result.current?.newGame());
        await act(async () => {
            await Promise.resolve();
        });
        expect(hook.result.current?.busyReason).toBe("resetting");
        await act(async () => {
            reset.resolve();
            await reset.promise;
        });
        expect(hook.result.current?.busy).toBe(false);
    });
});

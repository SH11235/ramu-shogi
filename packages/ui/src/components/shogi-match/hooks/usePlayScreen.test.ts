import {
    addMove,
    createEmptyHands,
    createInitialBoard,
    createKifuTree,
    getCurrentNode,
    type PositionState,
} from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type PlayRecord, playRecordTree } from "../../../record/playRecord";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import type { PlaySaves } from "./usePlayRecording";
import { usePlayScreen } from "./usePlayScreen";

vi.mock("../../../record/playRecord", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../record/playRecord")>()),
    playRecordTree: vi.fn(async () => ({})),
}));

function deferred() {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

type PlayScreenOptions = Parameters<typeof usePlayScreen>[0];

function renderPlayScreen(overrides: Partial<PlayScreenOptions> = {}, reactStrictMode = false) {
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
        navigation: { tree: createKifuTree(position, "startpos") } as UseKifuNavigationResult,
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
        handleStartReview: vi.fn(async () => true),
        applyEditedPosition: vi.fn(),
        importSfen: vi.fn(() => imported.promise),
        ...overrides,
    } as unknown as PlayScreenOptions;
    const hook = renderHook(usePlayScreen, { initialProps: options, reactStrictMode });
    return { hook, imported, reset, options };
}

it("対局設定で一覧を待つ間と取得に失敗したとき、盤に簡易 AI と表示しない", () => {
    const { hook, options } = renderPlayScreen({
        goteNnueSelection: { presetKey: "ramu", nnueId: null },
        isPresetsLoading: true,
    });
    expect(hook.result.current?.playerNames.gote).toBe("読み込み中…");
    expect(hook.result.current?.recordPlayerNames?.gote).not.toBe("読み込み中…");
    hook.rerender({ ...options, isPresetsLoading: false });
    expect(hook.result.current?.playerNames.gote).toBe("配布一覧を取得できませんでした");
});

describe("usePlayScreen phase transitions", () => {
    it.each([false, true])(
        "keeps phase effect ordering and visibility in StrictMode=%s",
        (strict) => {
            const calls: string[] = [];
            const onPlayPhaseChange = vi.fn((phase: string) => calls.push(`phase:${phase}`));
            const setSelection = vi.fn(() => calls.push("selection"));
            const setPromotionSelection = vi.fn(() => calls.push("promotion"));
            const setMessage = vi.fn(() => calls.push("message"));
            const { hook, options } = renderPlayScreen(
                {
                    onPlayPhaseChange,
                    setSelection,
                    setPromotionSelection,
                    setMessage,
                    message: { type: "error", code: "illegalMove", text: "illegal move" },
                },
                strict,
            );
            const mount = ["phase:setup", "selection", "promotion", "message", "selection"];
            expect(calls).toEqual(strict ? [...mount, ...mount] : mount);
            calls.length = 0;
            hook.rerender({ ...options, message: { type: "error", text: "other error" } });
            expect(calls).toEqual([]);
            hook.rerender({
                ...options,
                message: { type: "error", text: "other error" },
                playPhase: "paused",
            });
            expect(calls).toEqual(["phase:paused", "selection", "promotion"]);
            calls.length = 0;
            hook.rerender({ ...options, isPlayScreen: false, playPhase: "paused" });
            expect(calls).toEqual(["phase:paused"]);
            expect(options.stopAllEngines).not.toHaveBeenCalled();
            expect(options.resumeAutoPlay).not.toHaveBeenCalled();
            expect(options.cancelPendingStart).not.toHaveBeenCalled();
        },
    );
});

describe("usePlayScreen の研究ノートで開く", () => {
    it("局面の確定に失敗したら、後で編集を抜けても研究ノートを開かない", async () => {
        const onOpenAsStudy = vi.fn();
        const handleStartReview = vi.fn(async () => false);
        const { hook, options } = renderPlayScreen({
            isEditMode: true,
            handleStartReview,
            onOpenAsStudy,
        });

        await act(async () => hook.result.current?.openStudy?.());
        expect(handleStartReview).toHaveBeenCalledOnce();
        expect(onOpenAsStudy).not.toHaveBeenCalled();

        hook.rerender({ ...options, isEditMode: false });
        expect(onOpenAsStudy).not.toHaveBeenCalled();
    });

    it("編集を抜けた後に、確定した局面のツリーで研究ノートを開く", async () => {
        const onOpenAsStudy = vi.fn();
        const { hook, options } = renderPlayScreen({ isEditMode: true, onOpenAsStudy });
        const tree = createKifuTree(options.position, "sfen 4k4/9/9/9/9/9/9/9/4K4 b - 1");

        await act(async () => hook.result.current?.openStudy?.());
        expect(onOpenAsStudy).not.toHaveBeenCalled();

        hook.rerender({
            ...options,
            isEditMode: false,
            navigation: { ...options.navigation, tree },
        });
        expect(onOpenAsStudy).toHaveBeenCalledExactlyOnceWith(tree, {});
        expect(options.handleEnterEditMode).toHaveBeenCalledOnce();
    });

    it("編集中でなければクリックで研究ノートを開く", () => {
        const onOpenAsStudy = vi.fn();
        const { hook, options } = renderPlayScreen({ onOpenAsStudy });

        act(() => hook.result.current?.openStudy?.());

        expect(options.handleStartReview).not.toHaveBeenCalled();
        expect(onOpenAsStudy).toHaveBeenCalledExactlyOnceWith(options.navigation.tree, {});
    });
});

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

describe("usePlayScreen の「もう一局」", () => {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const finished: Partial<PlayScreenOptions> = {
        playPhase: "finished",
        timeSettings: { sente: time, gote: time },
    };
    const phaseOf = (hook: ReturnType<typeof renderPlayScreen>["hook"]) => [
        hook.result.current?.phase,
        hook.result.current?.preparingRematch,
    ];

    it("盤を戻してから対局が動き出すまで、設定の画面を挟まない", async () => {
        const start = deferred();
        const { hook, reset, options } = renderPlayScreen({
            ...finished,
            resumeAutoPlay: vi.fn(() => start.promise),
        });
        expect(phaseOf(hook)).toEqual(["finished", false]);
        act(() => hook.result.current?.rematch());
        await act(async () => hook.rerender({ ...options, playPhase: "setup" }));
        expect(phaseOf(hook)).toEqual(["playing", true]);
        expect(options.resumeAutoPlay).not.toHaveBeenCalled();

        await act(async () => reset.resolve());
        expect(options.resumeAutoPlay).toHaveBeenCalledTimes(1);
        expect(phaseOf(hook)).toEqual(["playing", true]);

        await act(async () =>
            hook.rerender({ ...options, playPhase: "playing", isMatchRunning: true }),
        );
        await act(async () => start.resolve());
        expect(phaseOf(hook)).toEqual(["playing", false]);
        await act(async () => hook.rerender({ ...options, playPhase: "finished" }));
        expect(phaseOf(hook)).toEqual(["finished", false]);
    });

    it("始められなかったら、設定の画面へ戻す", async () => {
        const { hook, reset, options } = renderPlayScreen(finished);
        act(() => hook.result.current?.rematch());
        await act(async () => hook.rerender({ ...options, playPhase: "setup" }));
        await act(async () => reset.resolve());
        expect(options.resumeAutoPlay).toHaveBeenCalledTimes(1);
        expect(phaseOf(hook)).toEqual(["setup", false]);
    });

    it("盤を戻している間にやめたら、始めずに設定の画面で止まる", async () => {
        const { hook, reset, options } = renderPlayScreen(finished);
        act(() => hook.result.current?.rematch());
        await act(async () => hook.rerender({ ...options, playPhase: "setup" }));
        act(() => hook.result.current?.cancelRematch());
        expect(phaseOf(hook)).toEqual(["setup", false]);
        await act(async () => reset.resolve());
        expect(options.resumeAutoPlay).not.toHaveBeenCalled();
        expect(hook.result.current?.busy).toBe(false);
    });

    it("AI の準備中にやめたら、始める試みを打ち切って設定の画面へ戻す", async () => {
        const start = deferred();
        const { hook, reset, options } = renderPlayScreen({
            ...finished,
            resumeAutoPlay: vi.fn(() => start.promise),
            cancelPendingStart: vi
                .fn(async () => start.resolve())
                .mockImplementationOnce(async () => {}),
        });
        act(() => hook.result.current?.rematch());
        await act(async () => hook.rerender({ ...options, playPhase: "setup" }));
        await act(async () => reset.resolve());
        expect(phaseOf(hook)).toEqual(["playing", true]);
        await act(async () => hook.result.current?.cancelRematch());
        expect(options.cancelPendingStart).toHaveBeenCalledTimes(2);
        expect(phaseOf(hook)).toEqual(["setup", false]);
        expect(hook.result.current?.busy).toBe(false);
    });

    it("開始局面へ戻せなかったら、始めずに設定の画面へ戻す", async () => {
        const { hook, reset, options } = renderPlayScreen(finished);
        act(() => hook.result.current?.rematch());
        await act(async () =>
            hook.rerender({ ...options, playPhase: "setup", moves: ["7g7f", "3c3d"] }),
        );
        await act(async () => reset.resolve());
        expect(options.resumeAutoPlay).not.toHaveBeenCalled();
        expect(phaseOf(hook)).toEqual(["setup", false]);
    });
});

it("記録した対局の終局後だけ、棋譜の全部と見ている局面を定跡へ渡す", () => {
    const onOpenInBook = vi.fn();
    const navigation = {
        kifMoves: [{ usiMove: "7g7f" }, { usiMove: "3c3d" }],
        state: { currentPly: 1 },
    } as unknown as UseKifuNavigationResult;
    const recorder = { records: true } as PlayScreenOptions["recorder"];
    const { hook, options } = renderPlayScreen({
        recorder,
        onOpenInBook,
        navigation: { ...renderPlayScreen().options.navigation, ...navigation },
        isMatchRunning: true,
        playPhase: "playing",
    });
    expect(hook.result.current?.openInBook).toBeNull();
    hook.rerender({ ...options, isMatchRunning: false, playPhase: "finished" });
    act(() => hook.result.current?.openInBook?.());
    expect(onOpenInBook).toHaveBeenCalledWith({
        sfen: "startpos",
        moves: ["7g7f", "3c3d"],
        ply: 1,
        names: [hook.result.current?.playerNames.sente, hook.result.current?.playerNames.gote],
    });
    hook.rerender({
        ...options,
        isMatchRunning: false,
        playPhase: "finished",
        recorder: { ...recorder, records: false },
    });
    expect(hook.result.current?.openInBook).toBeNull();
});

describe("usePlayScreen の対局の記録", () => {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const nnue = { presetKey: null, nnueId: null };
    const saved: PlayRecord = {
        id: "saved-game",
        startedAt: 1,
        startSfen: "startpos",
        moves: [],
        startPly: 0,
        sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
        players: { sente: "あなた", gote: "簡易AI" },
        nnue: { sente: nnue, gote: nnue },
        timeSettings: { sente: time, gote: time },
        searchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
        engineThreads: { sente: 0, gote: 0 },
        clocks: { sente: time, gote: time },
        hintCount: 0,
        result: null,
    };
    const recorderOf = (records: boolean) => {
        const onChange = vi.fn<(record: PlayRecord) => void>();
        const recorder = {
            saves: {
                saved: true,
                resumable: saved,
                onChange,
                onDiscard: vi.fn(),
                onResume: async () => saved,
                onResumeFailed: vi.fn(),
            },
            records,
            searchLimits: saved.searchLimits,
            engineThreads: saved.engineThreads,
            clocksRef: { current: { sente: time, gote: time } },
            restoreClocks: vi.fn(),
            applySettings: vi.fn(),
            importTree: vi.fn(),
        } as unknown as PlayScreenOptions["recorder"];
        return { onChange, recorder };
    };
    const playing: Partial<PlayScreenOptions> = {
        isMatchRunning: true,
        playPhase: "playing",
        moves: ["7g7f"],
    };

    it("取り消した新規対局の後に続きから指しても、元の対局として記録する", async () => {
        const { onChange, recorder } = recorderOf(true);
        const { hook, options } = renderPlayScreen({
            recorder,
            timeSettings: saved.timeSettings,
        });
        await act(async () => hook.result.current?.startMatch());

        await act(async () => hook.result.current?.resumeSaved());
        await act(async () => hook.rerender({ ...options, isPaused: true, playPhase: "paused" }));
        await act(async () => hook.rerender({ ...options, ...playing }));
        await act(async () => hook.rerender({ ...options, ...playing, moves: ["7g7f", "3c3d"] }));

        expect(onChange).toHaveBeenCalled();
        expect(new Set(onChange.mock.calls.map(([record]) => record.id))).toEqual(
            new Set(["saved-game"]),
        );
    });

    it("1 手も指さずに終わった対局も、結果を付けて渡す", async () => {
        const { onChange, recorder } = recorderOf(true);
        const { hook, options } = renderPlayScreen({
            recorder,
            timeSettings: saved.timeSettings,
            resumeAutoPlay: vi.fn(() => new Promise<void>(() => {})),
        });
        act(() => void hook.result.current?.startMatch());
        const started = { ...options, ...playing, moves: [] };
        await act(async () => hook.rerender(started));
        expect(onChange).not.toHaveBeenCalled();

        const gameResult = {
            winner: "gote",
            reason: { kind: "resignation", loser: "sente" },
            totalMoves: 0,
        } as const;
        const onDiscard = vi.mocked((recorder.saves as PlaySaves).onDiscard).mockClear();
        await act(async () =>
            hook.rerender({
                ...started,
                isMatchRunning: false,
                playPhase: "finished",
                gameResult: { ...gameResult, startSfen: "startpos", moves: [] },
            }),
        );
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange.mock.lastCall?.[0]).toMatchObject({ moves: [], result: gameResult });
        expect(onDiscard).not.toHaveBeenCalled();
    });

    it("定跡から戻ると、終えた対局の結果の画面を、見ていた局面で出し直す", async () => {
        const result = {
            winner: "gote",
            reason: { kind: "resignation", loser: "sente" },
            totalMoves: 2,
        } as const;
        const game: PlayRecord = {
            ...saved,
            moves: [{ usi: "7g7f" }, { usi: "3c3d" }],
            hintCount: 3,
            result,
        };
        const start = renderPlayScreen().options;
        let tree = start.navigation.tree;
        for (const move of ["7g7f", "3c3d"]) tree = addMove(tree, move, start.position);
        vi.mocked(playRecordTree).mockResolvedValueOnce(tree);
        const { onChange, recorder } = recorderOf(true);
        const onShow = vi.fn(() => game);
        const saves = { ...recorder.saves, finished: { ply: 1, onShow } } as PlaySaves;
        const { hook, options } = renderPlayScreen({ recorder: { ...recorder, saves } });
        await act(async () => {});

        expect(onShow).toHaveBeenCalledTimes(1);
        const [shown] = vi.mocked(recorder.importTree).mock.lastCall ?? [];
        expect(shown && getCurrentNode(shown).ply).toBe(1);
        expect(recorder.applySettings).toHaveBeenCalledWith(game);
        expect(options.setGameResult).toHaveBeenCalledWith({
            ...result,
            startSfen: "startpos",
            moves: ["7g7f", "3c3d"],
        });
        expect(options.setShowResultDialog).not.toHaveBeenCalledWith(true);
        expect(hook.result.current?.hintCount).toBe(3);
        expect(onChange).not.toHaveBeenCalled();
    });

    it("終えた対局を読み込めなければ、設定の画面のままにする", async () => {
        vi.mocked(playRecordTree).mockRejectedValueOnce(new Error("illegal move"));
        const { recorder } = recorderOf(true);
        const saves = { ...recorder.saves, finished: { ply: 1, onShow: () => saved } } as PlaySaves;
        const { hook, options } = renderPlayScreen({ recorder: { ...recorder, saves } });
        await act(async () => {});
        expect(options.setGameResult).not.toHaveBeenCalled();
        expect(hook.result.current).toMatchObject({ phase: "setup", busy: false });
    });

    it("記録しない設定で始めた対局は、途中で設定が変わっても記録しない", async () => {
        const { onChange, recorder } = recorderOf(false);
        const { hook, options } = renderPlayScreen({
            recorder,
            timeSettings: saved.timeSettings,
            resumeAutoPlay: vi.fn(() => new Promise<void>(() => {})),
        });
        act(() => void hook.result.current?.startMatch());
        await act(async () => hook.rerender({ ...options, ...playing }));
        await act(async () =>
            hook.rerender({
                ...options,
                ...playing,
                recorder: { ...recorder, records: true } as PlayScreenOptions["recorder"],
            }),
        );
        expect(onChange).not.toHaveBeenCalled();
    });
});

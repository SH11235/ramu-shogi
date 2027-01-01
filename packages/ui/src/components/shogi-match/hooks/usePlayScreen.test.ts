import {
    createEmptyHands,
    createInitialBoard,
    createKifuTree,
    type PositionState,
} from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlayRecord } from "../../../record/playRecord";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import { usePlayScreen } from "./usePlayScreen";

vi.mock("../../../record/playRecord", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../record/playRecord")>()),
    playRecordTree: async () => ({}),
}));

function deferred() {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

const BISHOP_HANDICAP = "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";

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
        matchStartPly: 0,
        setMatchStartPly: vi.fn(),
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
        editOriginal: null,
        importSfen: vi.fn(() => imported.promise),
        recorder: {},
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

it("パスできない知らせは、選んでいる駒をそのままにして、しばらくしたら消す", () => {
    vi.useFakeTimers();
    try {
        const { hook, options } = renderPlayScreen({ playPhase: "playing" });
        vi.mocked(options.setSelection).mockClear();
        vi.mocked(options.setMessage).mockClear();
        hook.rerender({
            ...options,
            message: { type: "error", code: "passRefused", text: "パス権がありません" },
        });
        vi.advanceTimersByTime(10_000);
        expect(options.setMessage).toHaveBeenCalledExactlyOnceWith(null);
        expect(options.setSelection).not.toHaveBeenCalled();
    } finally {
        vi.useRealTimers();
    }
});

it("盤の準備と引き継いだ局面の取り込みが済んだら、1 度だけ知らせる", () => {
    const onPlayReady = vi.fn();
    const { hook, options } = renderPlayScreen({ onPlayReady, positionReady: false });
    expect(onPlayReady).not.toHaveBeenCalled();
    hook.rerender({ ...options, positionReady: true });
    hook.rerender({ ...options, positionReady: true, playPhase: "paused" });
    expect(onPlayReady).toHaveBeenCalledTimes(1);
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

describe("usePlayScreen の研究ノートの局面を並べる編集", () => {
    const onCancel = vi.fn();
    const studyPosition = { creating: false, onCancel };

    it("盤を読み込む前から編集の画面にし、対局の設定を挟まない", () => {
        const { hook } = renderPlayScreen({ studyPosition, positionReady: false });
        expect(hook.result.current?.phase).toBe("editing");
    });

    it("やめると、盤を戻さず開いた側へ知らせる", () => {
        const { hook, options } = renderPlayScreen({ studyPosition, playPhase: "editing" });
        act(() => hook.result.current?.cancelPositionEditor());
        expect(onCancel).toHaveBeenLastCalledWith(false);
        hook.rerender({ ...options, startSfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1" });
        act(() => hook.result.current?.cancelPositionEditor());
        expect(onCancel).toHaveBeenLastCalledWith(true);
        expect(options.applyEditedPosition).not.toHaveBeenCalled();
    });

    it("作ると決めてから局面を確定し終えるまでも、作成中として編集を止める", async () => {
        const review = deferred();
        const { hook } = renderPlayScreen({
            studyPosition,
            playPhase: "editing",
            isEditMode: true,
            editAllowed: true,
            startSfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1",
            onOpenAsStudy: vi.fn(),
            handleStartReview: vi.fn(() => review.promise.then(() => false)),
        });
        expect(hook.result.current?.studyPosition?.creating).toBe(false);
        act(() => hook.result.current?.openStudy?.());
        expect(hook.result.current?.studyPosition?.creating).toBe(true);
        await act(async () => review.resolve());
        expect(hook.result.current?.studyPosition?.creating).toBe(false);
    });

    it("読み直した後も、平手から変えてあれば、やめる前に確かめられる", () => {
        const { hook, options } = renderPlayScreen({ studyPosition, playPhase: "editing" });
        expect(hook.result.current?.hasEdits).toBe(false);
        hook.rerender({ ...options, startSfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1" });
        expect(hook.result.current?.hasEdits).toBe(true);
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

    it.each([
        { chosen: "振り駒", side: "gote" as const, notice: "振り駒の結果、あなたは後手です" },
        { chosen: "先手・後手", side: null, notice: null },
    ])(
        "手番が $chosen なら、始める前に 1 度だけ先後を確かめて知らせる",
        async ({ side, notice }) => {
            const calls: string[] = [];
            const { hook, reset, options } = renderPlayScreen({
                ...finished,
                drawRandomSide: vi.fn(() => {
                    calls.push("draw");
                    return side;
                }),
                resumeAutoPlay: vi.fn(async () => {
                    calls.push("start");
                }),
            });
            act(() => hook.result.current?.rematch());
            await act(async () => hook.rerender({ ...options, playPhase: "setup" }));
            expect(calls).toEqual([]);
            await act(async () => reset.resolve());
            expect(calls).toEqual(["draw", "start"]);
            await act(async () =>
                hook.rerender({ ...options, playPhase: "playing", isMatchRunning: true }),
            );
            expect(hook.result.current?.startNotice).toBe(notice);
        },
    );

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

    it("終えた対局へ戻すときは、設定の画面を挟まずに読み込み、記録し直さない", async () => {
        const { onChange, recorder } = recorderOf(true);
        const result = {
            winner: "gote" as const,
            reason: { kind: "resignation" as const, loser: "sente" as const },
            totalMoves: 1,
        };
        const finished = { ...saved, moves: [{ usi: "7g7f" }], hintCount: 2, result };
        const onPlayPhaseChange = vi.fn();
        const { hook, options } = renderPlayScreen({
            recorder: { ...recorder, saves: { ...recorder.saves, finished } } as typeof recorder,
            timeSettings: saved.timeSettings,
            onPlayPhaseChange,
            positionReady: false,
        });
        expect(hook.result.current?.phase).toBe("finished");
        expect(recorder.importTree).not.toHaveBeenCalled();

        await act(async () => hook.rerender({ ...options, positionReady: true }));
        expect(recorder.applySettings).toHaveBeenCalledExactlyOnceWith(finished);
        expect(recorder.importTree).toHaveBeenCalledOnce();
        const restored = { ...result, startSfen: saved.startSfen, moves: ["7g7f"] };
        expect(options.setGameResult).toHaveBeenCalledExactlyOnceWith(restored);
        expect(options.setShowResultDialog).toHaveBeenLastCalledWith(false);
        expect(options.setMatchStartPly).toHaveBeenLastCalledWith(0);

        await act(async () =>
            hook.rerender({
                ...options,
                playPhase: "finished",
                moves: ["7g7f"],
                gameResult: restored,
            }),
        );
        expect(hook.result.current?.phase).toBe("finished");
        expect(hook.result.current?.hintCount).toBe(2);
        expect(onChange).not.toHaveBeenCalled();
    });

    it("終えた対局を読み込めなければ、設定の画面から始める", async () => {
        const { recorder } = recorderOf(true);
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const finished = {
            ...saved,
            result: { winner: null, reason: { kind: "repetition" as const }, totalMoves: 1 },
        };
        const { hook, options } = renderPlayScreen({
            recorder: {
                ...recorder,
                saves: { ...recorder.saves, finished },
                importTree: () => {
                    throw new Error("broken record");
                },
            } as unknown as typeof recorder,
            timeSettings: saved.timeSettings,
        });
        await act(async () => {});
        expect(hook.result.current?.phase).toBe("setup");
        expect(hook.result.current?.busy).toBe(false);
        expect(options.setGameResult).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledOnce();
        error.mockRestore();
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

describe("usePlayScreen の開始局面の編集", () => {
    const CUSTOM = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

    it("編集をやめると、始めたときの局面に戻してから閉じる", () => {
        const { hook, options } = renderPlayScreen({ playPhase: "editing" });
        hook.result.current?.cancelPositionEditor();
        expect(hook.result.current?.hasEdits).toBe(false);
        expect(options.applyEditedPosition).not.toHaveBeenCalled();
        expect(options.setPositionEditOpen).toHaveBeenLastCalledWith(false);

        const editOriginal = { ...options.position, turn: "gote" as const };
        hook.rerender({ ...options, editOriginal });
        expect(hook.result.current?.hasEdits).toBe(true);
        hook.result.current?.cancelPositionEditor();
        expect(options.applyEditedPosition).toHaveBeenCalledExactlyOnceWith(editOriginal);
    });

    it.each(["closePositionEditor", "cancelPositionEditor"] as const)(
        "%s で編集を閉じたら、編集中の知らせを設定へ持ち越さない",
        (close) => {
            const { hook, options } = renderPlayScreen({ playPhase: "editing" });
            hook.result.current?.[close]();
            expect(options.setMessage).toHaveBeenLastCalledWith(null);
        },
    );

    it.each([
        ["対局の設定では、選択肢にある駒落ちを知らせない", undefined, null],
        [
            "研究ノートの局面では、駒落ちも編集を開く前から知らせる",
            { creating: false, onCancel: vi.fn() },
            { sfen: BISHOP_HANDICAP, moves: [], editing: false },
        ],
    ])("%s", (_name, studyPosition, expected) => {
        const onPlayStartEdited = vi.fn();
        renderPlayScreen({ onPlayStartEdited, studyPosition, startSfen: BISHOP_HANDICAP });
        expect(onPlayStartEdited.mock.calls).toEqual([[expected]]);
    });

    it("選んだ始まりを、手順と編集中かどうかと一緒に知らせる", () => {
        const onPlayStartEdited = vi.fn();
        const { hook, options } = renderPlayScreen({ onPlayStartEdited });
        const show = (next: Partial<PlayScreenOptions>) => {
            onPlayStartEdited.mockClear();
            hook.rerender({ ...options, ...next });
            return onPlayStartEdited.mock.calls;
        };
        expect(onPlayStartEdited).toHaveBeenLastCalledWith(null);
        expect(show({ playPhase: "editing", startSfen: CUSTOM })).toEqual([
            [{ sfen: CUSTOM, moves: [], editing: true }],
        ]);
        expect(show({ startSfen: CUSTOM })).toEqual([
            [{ sfen: CUSTOM, moves: [], editing: false }],
        ]);
        const rookHandicap = "lnsgkgsnl/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
        expect(show({ startSfen: rookHandicap })).toEqual([[null]]);
        expect(show({ moves: ["7g7f"] })).toEqual([
            [{ sfen: "startpos", moves: ["7g7f"], editing: false }],
        ]);
        expect(show({ startSfen: CUSTOM, playPhase: "playing" })).toEqual([]);
    });

    it("控えた局面を読み終えたら編集を開き、読めずに平手で始まったら開かない", () => {
        const restored = renderPlayScreen({ openEditorOnReady: "restored", positionReady: false });
        expect(restored.options.setPositionEditOpen).not.toHaveBeenCalled();
        restored.hook.rerender({ ...restored.options, positionReady: true, startSfen: CUSTOM });
        expect(restored.options.setPositionEditOpen).toHaveBeenCalledExactlyOnceWith(true);

        const broken = renderPlayScreen({ openEditorOnReady: "restored" });
        expect(broken.options.setPositionEditOpen).not.toHaveBeenCalled();
    });

    it("利用者が編集を選んで来たときは、平手から始まっても編集を 1 回だけ開く", () => {
        const { hook, options } = renderPlayScreen({
            openEditorOnReady: "requested",
            positionReady: false,
        });
        expect(options.setPositionEditOpen).not.toHaveBeenCalled();
        hook.rerender({ ...options, positionReady: true });
        hook.rerender({ ...options, positionReady: true });
        expect(options.setPositionEditOpen).toHaveBeenCalledExactlyOnceWith(true);
    });

    describe("手順のある棋譜を引き継いだとき", () => {
        const handedOver = (overrides: Partial<PlayScreenOptions> = {}) => {
            const importTree = vi.fn();
            const entered = deferred();
            const t = renderPlayScreen({
                moves: ["7g7f", "3c3d"],
                recorder: { importTree } as unknown as PlayScreenOptions["recorder"],
                handleEnterEditMode: vi.fn(() => entered.promise),
                applyEditedPosition: vi.fn(async () => {}),
                ...overrides,
            });
            const tree = t.options.navigation.tree;
            act(() => t.hook.result.current?.openPositionEditor());
            // 編集に入ると、棋譜はいまの局面から始まるものに作り直される
            const emptied = createKifuTree(t.options.position, CUSTOM);
            const editing = {
                ...t.options,
                playPhase: "editing" as const,
                isEditMode: true,
                moves: [],
                startSfen: CUSTOM,
                navigation: { ...t.options.navigation, tree: emptied },
            };
            const show = (next: Partial<PlayScreenOptions> = {}) =>
                t.hook.rerender({ ...editing, ...next });
            show();
            return { ...t, importTree, entered, tree, show };
        };

        it.each([true, false])(
            "編集をやめると、開始局面と手順ごと元に戻す（駒を動かした %s）",
            async (moved) => {
                const t = handedOver();
                const original = { ...t.options.position, turn: "gote" as const };
                if (moved) t.show({ editOriginal: original });
                act(() => t.hook.result.current?.cancelPositionEditor());
                expect(t.options.setPositionEditOpen).toHaveBeenLastCalledWith(false);
                // 戻し終えるまで、手順の無い局面で対局を始めさせない
                expect(t.hook.result.current?.busy).toBe(true);
                expect(t.importTree).not.toHaveBeenCalled();
                await act(async () => t.entered.resolve());
                expect(t.options.applyEditedPosition).toHaveBeenCalledExactlyOnceWith(
                    moved ? original : t.options.position,
                );
                expect(t.importTree).toHaveBeenCalledExactlyOnceWith(t.tree);
                expect(t.hook.result.current?.busy).toBe(false);
            },
        );

        it("何も変えずに決めても、手順を失わない", async () => {
            const t = handedOver();
            act(() => t.hook.result.current?.closePositionEditor());
            await act(async () => t.entered.resolve());
            expect(t.importTree).toHaveBeenCalledExactlyOnceWith(t.tree);
        });

        it("変えて決めたら、その局面から始める。もう一度開いてやめても、前の手順は戻さない", async () => {
            const t = handedOver();
            t.show({ editOriginal: { ...t.options.position, turn: "gote" } });
            act(() => t.hook.result.current?.closePositionEditor());
            t.show({ playPhase: "setup" });
            act(() => t.hook.result.current?.openPositionEditor());
            act(() => t.hook.result.current?.cancelPositionEditor());
            await act(async () => t.entered.resolve());
            expect(t.importTree).not.toHaveBeenCalled();
        });

        const start = { sfen: "startpos", moves: ["7g7f", "3c3d"] };

        it("何も変えずに研究ノートで開くと、棋譜を渡し、戻す始まりを手順ごと知らせる", async () => {
            const onOpenAsStudy = vi.fn();
            const onPlayStartEdited = vi.fn();
            const t = handedOver({
                onOpenAsStudy,
                onPlayStartEdited,
                reportStartAfterChoice: true,
            });
            expect(onPlayStartEdited).not.toHaveBeenCalled();
            await act(async () => t.hook.result.current?.openStudy?.());
            expect(onOpenAsStudy).toHaveBeenCalledExactlyOnceWith(t.tree, {});
            expect(onPlayStartEdited).toHaveBeenCalledExactlyOnceWith({ ...start, editing: false });
            expect(t.options.handleStartReview).not.toHaveBeenCalled();
        });

        it("編集の途中も、変えるまでは元の手順ごと知らせ、変えたらその局面を知らせる", () => {
            const onPlayStartEdited = vi.fn();
            const t = handedOver({ onPlayStartEdited });
            expect(onPlayStartEdited).toHaveBeenLastCalledWith({ ...start, editing: true });
            t.show({ editOriginal: { ...t.options.position, turn: "gote" } });
            expect(onPlayStartEdited).toHaveBeenLastCalledWith({
                sfen: CUSTOM,
                moves: [],
                editing: true,
            });
        });

        it("何も変えずに決めると、戻し終えてから手順ごと知らせる", async () => {
            const onPlayStartEdited = vi.fn();
            const t = handedOver({ onPlayStartEdited, reportStartAfterChoice: true });
            act(() => t.hook.result.current?.closePositionEditor());
            t.show({ playPhase: "setup" });
            expect(onPlayStartEdited).not.toHaveBeenCalled();
            t.hook.rerender(t.options);
            await act(async () => t.entered.resolve());
            expect(onPlayStartEdited).toHaveBeenCalledExactlyOnceWith({ ...start, editing: false });
        });
    });

    it("引き継いだ局面を出しただけでは知らせず、利用者が選び直したら知らせる", async () => {
        const onPlayStartEdited = vi.fn();
        const { hook, options, reset } = renderPlayScreen({
            onPlayStartEdited,
            reportStartAfterChoice: true,
            startSfen: CUSTOM,
        });
        hook.rerender({ ...options, moves: ["5i5h"] });
        hook.rerender(options);
        expect(onPlayStartEdited).not.toHaveBeenCalled();

        act(() => hook.result.current?.resetToStartpos());
        expect(onPlayStartEdited).not.toHaveBeenCalled();
        hook.rerender({ ...options, startSfen: "startpos" });
        await act(async () => reset.resolve());
        expect(onPlayStartEdited).toHaveBeenCalledExactlyOnceWith(null);
    });

    describe("控えた局面があるかもしれないときの編集", () => {
        const openEditor = (overrides: Partial<PlayScreenOptions> = {}) => {
            const onPlayStartEdited = vi.fn();
            const t = renderPlayScreen({
                onPlayStartEdited,
                reportStartAfterChoice: true,
                startSfen: CUSTOM,
                applyEditedPosition: vi.fn(async () => {}),
                recorder: { importTree: vi.fn() } as unknown as PlayScreenOptions["recorder"],
                ...overrides,
            });
            act(() => t.hook.result.current?.openPositionEditor());
            const show = (next: Partial<PlayScreenOptions> = {}) =>
                t.hook.rerender({ ...t.options, ...next });
            show({ playPhase: "editing" });
            return { ...t, onPlayStartEdited, show };
        };

        it("何も変えずに開いてやめただけでは知らせない", async () => {
            const { hook, onPlayStartEdited, show } = openEditor();
            await act(async () => hook.result.current?.cancelPositionEditor());
            show();
            expect(onPlayStartEdited).not.toHaveBeenCalled();
        });

        it("局面を変えたら、編集の途中から知らせる", () => {
            const { options, onPlayStartEdited, show } = openEditor();
            const changed = "4k4/9/9/9/9/9/9/9/4K4 w - 1";
            const editOriginal = { ...options.position, turn: "gote" as const };
            show({ playPhase: "editing", editOriginal, startSfen: changed });
            expect(onPlayStartEdited).toHaveBeenLastCalledWith({
                sfen: changed,
                moves: [],
                editing: true,
            });
        });

        it("何も変えずに決めたら、編集して決めた局面として知らせる", async () => {
            const { hook, onPlayStartEdited, show } = openEditor();
            await act(async () => hook.result.current?.closePositionEditor());
            show();
            expect(onPlayStartEdited).toHaveBeenLastCalledWith({
                sfen: CUSTOM,
                moves: [],
                editing: false,
            });
        });

        it.each([
            { startSfen: CUSTOM, reported: { sfen: CUSTOM, moves: [], editing: false } },
            { startSfen: "startpos", reported: null },
        ])(
            "引き継いだ局面を変えずに研究ノートで開くと、戻す始まりとして知らせる（$startSfen）",
            ({ startSfen, reported }) => {
                const onOpenAsStudy = vi.fn();
                const { hook, onPlayStartEdited, options } = openEditor({
                    onOpenAsStudy,
                    startSfen,
                });
                act(() => hook.result.current?.openStudy?.());
                expect(onOpenAsStudy).toHaveBeenCalledExactlyOnceWith(options.navigation.tree, {});
                expect(onPlayStartEdited).toHaveBeenCalledExactlyOnceWith(reported);
            },
        );
    });
});

it("準備をやめると、始める試みを打ち切り、選んだ局面は動かさずに知らせる", async () => {
    const start = deferred();
    const { hook, options } = renderPlayScreen({
        resumeAutoPlay: vi.fn(() => start.promise),
        cancelPendingStart: vi.fn(async () => start.resolve()),
    });
    act(() => void hook.result.current?.startMatch());
    expect(hook.result.current?.busyReason).toBe("starting");
    await act(async () => hook.result.current?.cancelStart());
    expect(hook.result.current).toMatchObject({ busy: false, phase: "setup" });
    expect(options.stopAllEngines).toHaveBeenCalledOnce();
    expect(options.setMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: "対局の準備をやめました", aiUnavailable: true }),
    );
    expect(options.handleResetToStartpos).not.toHaveBeenCalled();
    expect(options.importSfen).not.toHaveBeenCalled();
});

it("振り駒の結果は、引き継いだ手順の長さによらず、この対局の 2 手目で消える", async () => {
    const { hook, options } = renderPlayScreen({ moves: ["7g7f", "3c3d"] });
    await act(async () => hook.result.current?.startMatch("振り駒の結果"));
    const show = (moves: string[]) => {
        hook.rerender({
            ...options,
            playPhase: "playing",
            isMatchRunning: true,
            matchStartPly: 2,
            moves,
        });
        return hook.result.current?.startNotice;
    };
    expect(show(["7g7f", "3c3d"])).toBe("振り駒の結果");
    expect(show(["7g7f", "3c3d", "2g2f"])).toBe("振り駒の結果");
    expect(show(["7g7f", "3c3d", "2g2f", "8c8d"])).toBeNull();
});

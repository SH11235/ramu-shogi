import {
    createEmptyHands,
    createInitialBoard,
    createInitialPositionState,
    createKifuTree,
    type NnueSelection,
    type PassRightsState,
    type PositionState,
} from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PassRightsSettings } from "../types";
import { getMatchNnueSelections, useGameControls } from "./useGameControls";
import type { UseKifuNavigationResult } from "./useKifuNavigation";

const selections = {
    sente: { presetKey: "RAMU", nnueId: null },
    gote: { presetKey: "COCO", nnueId: null },
};
const engines = [
    { id: "builtin", kind: "internal" as const },
    { id: "usi", kind: "external" as const },
];

describe("match NNUE requirements", () => {
    it("does not require retained built-in models for an external-engine match", () => {
        expect(
            getMatchNnueSelections(
                {
                    sente: { role: "engine", engineId: "usi" },
                    gote: { role: "engine", engineId: "usi" },
                },
                engines,
                selections,
            ),
        ).toEqual([]);
    });
    it("requires only the internal side in a mixed-engine match", () => {
        expect(
            getMatchNnueSelections(
                {
                    sente: { role: "engine", engineId: "usi" },
                    gote: { role: "engine", engineId: "builtin" },
                },
                engines,
                selections,
            ),
        ).toEqual([selections.gote]);
    });
    it("resolves unspecified engine IDs to the default and excludes human sides", () => {
        const sides = { sente: { role: "engine" as const }, gote: { role: "human" as const } };
        expect(getMatchNnueSelections(sides, engines, selections)).toEqual([selections.sente]);
        expect(getMatchNnueSelections(sides, [...engines].reverse(), selections)).toEqual([]);
    });
    it("checks the default model when a removed engine ID remains in saved settings", () => {
        const sides = {
            sente: { role: "engine" as const, engineId: "removed-usi" },
            gote: { role: "human" as const },
        };
        expect(getMatchNnueSelections(sides, engines, selections)).toEqual([selections.sente]);
        expect(getMatchNnueSelections(sides, [...engines].reverse(), selections)).toEqual([]);
    });
});

const setVisibility = (state: DocumentVisibilityState) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
    document.dispatchEvent(new Event("visibilitychange"));
};

/** テスト側で好きな時に解決できる Promise。 */
function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

function renderControls({
    isPaused = false,
    isEditMode = false,
    startTimeProblem = null,
    passRightsSettings = { enabled: false, senteInitialCount: 0, goteInitialCount: 0 },
    // 局面と、棋譜の根に残っているパス権
    leftRights,
    rootRights = leftRights,
    currentPly = 0,
}: {
    isPaused?: boolean;
    isEditMode?: boolean;
    startTimeProblem?: string | null;
    passRightsSettings?: PassRightsSettings;
    leftRights?: PassRightsState;
    rootRights?: PassRightsState;
    currentPly?: number;
} = {}) {
    const position: PositionState = {
        board: createInitialBoard(),
        hands: createEmptyHands(),
        turn: "sente",
        ply: 1,
        passRights: leftRights,
    };
    const nnue = deferred<boolean>();
    const engines = deferred<boolean>();
    const startTicking = vi.fn();
    const setIsMatchRunning = vi.fn();
    const setIsPaused = vi.fn();
    const props = {
        positionRef: { current: position },
        navigation: {
            state: { currentPly },
            tree: createKifuTree({ ...position, passRights: rootRights }, "startpos"),
            reset: vi.fn(),
        } as unknown as UseKifuNavigationResult,
        isMatchRunning: false,
        isPaused,
        isEditMode,
        positionReady: true,
        startTimeProblem,
        startSfen: "startpos",
        passRightsSettings,
        sides: {
            sente: { role: "human" as const },
            gote: { role: "engine" as const, engineId: "builtin" },
        },
        engineOptions: [],
        senteNnueSelection: selections.sente,
        goteNnueSelection: selections.gote,
        matchEndedRef: { current: false },
        turnStartTimeRef: { current: 0 },
        stopTicking: vi.fn(),
        startTicking,
        resetClocks: vi.fn(),
        stopAllEngines: vi.fn(async () => {}),
        prepareEngines: vi.fn(() => engines.promise),
        ensureMatchNnue: vi.fn(() => nnue.promise),
        clearLegalCache: vi.fn(),
        refreshStartSfen: vi.fn(async () => "startpos"),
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
    } as unknown as Parameters<typeof useGameControls>[0];
    const hook = renderHook(() => useGameControls(props));
    let starting: Promise<void> = Promise.resolve();
    const start = async () => {
        await act(async () => {
            starting = hook.result.current.resumeAutoPlay();
        });
        return () => starting;
    };
    const settle = async (fn: () => void) => {
        await act(async () => {
            fn();
            await Promise.resolve();
        });
    };
    return {
        hook,
        nnue,
        engines,
        start,
        settle,
        startTicking,
        setIsMatchRunning,
        setIsPaused,
        props,
    };
}

describe("starting a review", () => {
    it("keeps editing when SFEN conversion fails", async () => {
        const { hook, props } = renderControls({ isEditMode: true });
        vi.mocked(props.refreshStartSfen).mockRejectedValueOnce(new Error("Invalid position"));

        await act(async () => {
            expect(await hook.result.current.handleStartReview()).toBe(false);
        });

        expect(props.setIsEditMode).not.toHaveBeenCalled();
        expect(props.navigation.reset).not.toHaveBeenCalled();
        expect(props.setMessage).toHaveBeenCalledWith({
            text: "局面の確定に失敗しました。",
            type: "error",
        });
    });
});

describe("pass rights of a match", () => {
    const settings = { enabled: true, senteInitialCount: 5, goteInitialCount: 0 };
    const chosen = { sente: 5, gote: 0 };
    const off = { ...settings, enabled: false };
    const run = async (options: Parameters<typeof renderControls>[0]) => {
        const c = renderControls({ passRightsSettings: settings, ...options });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.setIsMatchRunning).toHaveBeenCalledWith(true);
        return c;
    };

    it.each([
        ["no rights yet", undefined],
        ["rights left from other settings", { sente: 2, gote: 2 }],
    ])("starts with the chosen counts from a position with %s", async (_, leftRights) => {
        const { props } = await run({ leftRights });
        expect(props.positionRef.current.passRights).toEqual(chosen);
        expect(props.navigation.reset).toHaveBeenCalledWith(
            expect.objectContaining({ passRights: chosen }),
            "startpos",
        );
    });

    it.each([
        ["a paused match", { isPaused: true, rootRights: { sente: 2, gote: 2 } }],
        ["a record that began with the chosen counts", { rootRights: chosen }],
    ])("keeps the remaining counts of %s", async (_, options) => {
        const leftRights = { sente: 3, gote: 0 };
        const { props } = await run({ leftRights, currentPly: 4, ...options });
        expect(props.positionRef.current.passRights).toEqual(leftRights);
        expect(props.navigation.reset).not.toHaveBeenCalled();
    });

    it("uses the counts changed while the engine was being prepared", async () => {
        const c = renderControls({ passRightsSettings: settings });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        c.props.passRightsSettings = { ...settings, goteInitialCount: 1 };
        c.hook.rerender();
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.props.positionRef.current.passRights).toEqual({ sente: 5, gote: 1 });
    });

    it("starts from the edited position, not from the start of the old record", async () => {
        const c = renderControls({ passRightsSettings: settings, isEditMode: true });
        vi.mocked(c.props.refreshStartSfen).mockResolvedValue("edited");
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.props.navigation.reset).toHaveBeenLastCalledWith(
            expect.objectContaining({ passRights: chosen }),
            "edited",
        );
    });

    it.each([
        ["a record continued from its middle", { leftRights: chosen }, 4],
        ["a middle position that becomes the new start", {}, 0],
        [
            "a position edited in the middle of a record",
            { isEditMode: true, passRightsSettings: off },
            0,
        ],
    ])("remembers where %s began", async (_, options, startPly) => {
        const { props } = await run({ currentPly: 4, ...options });
        expect(props.setMatchStartPly).toHaveBeenCalledExactlyOnceWith(startPly);
    });

    it("remembers where a record loaded after confirming the edited position began", async () => {
        const c = renderControls({ passRightsSettings: off, isEditMode: true, currentPly: 10 });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        c.props.isEditMode = false;
        c.props.navigation = { ...c.props.navigation, state: { currentPly: 3 } } as never;
        c.hook.rerender();
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.props.setMatchStartPly).toHaveBeenCalledExactlyOnceWith(3);
    });

    it("keeps where a paused match began unless it resumes from an earlier position", async () => {
        const { props } = await run({ currentPly: 4, isPaused: true });
        const update = vi.mocked(props.setMatchStartPly).mock.calls[0][0] as (
            ply: number,
        ) => number;
        expect([update(2), update(6)]).toEqual([2, 4]);
    });

    it("starts anew with the chosen counts when another record replaces the paused match", async () => {
        const c = renderControls({ passRightsSettings: settings, isPaused: true });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        c.props.isPaused = false;
        c.hook.rerender();
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.props.positionRef.current.passRights).toEqual(chosen);
        expect(c.props.navigation.reset).toHaveBeenCalledOnce();
        expect(c.setIsMatchRunning).toHaveBeenCalledWith(true);
    });

    it("leaves the position untouched when the engine cannot be prepared", async () => {
        const c = renderControls({ passRightsSettings: settings });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        await c.settle(() => c.engines.resolve(false));
        await started();
        expect(c.setIsMatchRunning).not.toHaveBeenCalled();
        expect(c.props.positionRef.current.passRights).toBeUndefined();
        expect(c.props.navigation.reset).not.toHaveBeenCalled();
    });
});

describe("starting a match", () => {
    afterEach(() => setVisibility("visible"));

    it.each([
        ["a new match", false],
        ["a paused match", true],
    ])("refuses %s from a position with doubled pawns", async (_, isPaused) => {
        const c = renderControls({ isPaused });
        const { board } = c.props.positionRef.current;
        board["5e"] = board["1g"];
        board["1g"] = null;
        const started = await c.start();
        await started();
        expect(c.props.setMessage).toHaveBeenCalledWith(
            expect.objectContaining({ text: "先手が二歩なので対局はできません" }),
        );
        expect(c.props.ensureMatchNnue).not.toHaveBeenCalled();
        expect(c.setIsMatchRunning).not.toHaveBeenCalled();
    });

    it("refuses to start with a clock that would run out at once", async () => {
        const c = renderControls({ startTimeProblem: "時間が足りません" });
        const started = await c.start();
        await started();
        expect(c.props.setMessage).toHaveBeenCalledWith({
            text: "時間が足りません",
            type: "warning",
        });
        expect(c.props.ensureMatchNnue).not.toHaveBeenCalled();
        expect(c.setIsMatchRunning).not.toHaveBeenCalled();
    });

    it.each([
        ["a new match", false],
        ["a paused match", true],
    ])("starts the clock of %s only after a hidden tab comes back", async (_, isPaused) => {
        const c = renderControls({ isPaused });
        setVisibility("hidden");
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        await c.settle(() => c.engines.resolve(true));
        expect(c.startTicking).not.toHaveBeenCalled();
        expect(c.setIsMatchRunning).not.toHaveBeenCalled();

        await act(async () => {
            setVisibility("visible");
            await started();
        });
        expect(c.setIsMatchRunning).toHaveBeenCalledWith(true);
        expect(c.startTicking).toHaveBeenCalledWith("sente");
    });

    it.each([
        ["a new match", false],
        ["a paused match", true],
    ])("runs the clock of the side to move when %s begins", async (_, isPaused) => {
        const c = renderControls({ isPaused });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        c.props.positionRef.current = { ...c.props.positionRef.current, turn: "gote" };
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.startTicking.mock.calls).toEqual([["gote"]]);
    });

    it("gives up while the tab stays hidden when the screen is left", async () => {
        const c = renderControls();
        setVisibility("hidden");
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        await c.settle(() => c.engines.resolve(true));
        c.hook.unmount();
        await started();
        expect(c.setIsMatchRunning).not.toHaveBeenCalled();
        expect(c.startTicking).not.toHaveBeenCalled();
    });

    it("does not prepare engines when the screen is left while the model is still loading", async () => {
        const c = renderControls();
        const started = await c.start();
        c.hook.unmount();
        c.nnue.resolve(true);
        c.engines.resolve(true);
        await started();
        expect(c.props.prepareEngines).not.toHaveBeenCalled();
        expect(c.startTicking).not.toHaveBeenCalled();
    });

    it("does not start the clock when paused before the engines finish preparing", async () => {
        const c = renderControls();
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        await act(async () => {
            await c.hook.result.current.pauseAutoPlay();
        });
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.setIsMatchRunning).not.toHaveBeenCalledWith(true);
        expect(c.startTicking).not.toHaveBeenCalled();
    });

    it("drops a pending resume when the position is opened for editing", async () => {
        const c = renderControls({ isPaused: true });
        const started = await c.start();
        await c.settle(() => c.nnue.resolve(true));
        act(() => c.hook.result.current.enterEditModeFromPaused());
        await c.settle(() => c.engines.resolve(true));
        await started();
        expect(c.props.setIsEditMode).toHaveBeenCalledWith(true);
        expect(c.setIsMatchRunning).not.toHaveBeenCalled();
        expect(c.startTicking).not.toHaveBeenCalled();
    });

    it("lets quitting wait for a pending resume and keeps it from restarting the old game", async () => {
        const c = renderControls({ isPaused: true });
        const started = await c.start();
        let cancelled = false;
        await act(async () => {
            void c.hook.result.current.cancelPendingStart().then(() => {
                cancelled = true;
            });
            await Promise.resolve();
        });
        // 打ち切った試みが評価関数の確認を待っている間は、やめる処理も待つ。
        expect(cancelled).toBe(false);
        await c.settle(() => c.nnue.resolve(true));
        await started();
        await act(async () => {
            await Promise.resolve();
        });
        expect(cancelled).toBe(true);
        expect(c.props.prepareEngines).not.toHaveBeenCalled();
        expect(c.setIsPaused).not.toHaveBeenCalledWith(false);
        expect(c.startTicking).not.toHaveBeenCalled();

        // 打ち切ったあとは、次の操作が二重実行の防止に阻まれない。
        await c.start();
        expect(c.props.ensureMatchNnue).toHaveBeenCalledTimes(2);
    });
});

describe("対局開始と自動の AI の選択", () => {
    it("自動の選択が決まるのを待ち、決まった AI でダウンロードを確かめる", async () => {
        const position = createInitialPositionState();
        const RAMU = { presetKey: "ramu", nnueId: null };
        const COCO = { presetKey: "coco", nnueId: null };
        let decide: (value: { sente: NnueSelection; gote: NnueSelection }) => void = () => {};
        const ensureMatchNnue = vi.fn(async () => false);
        const waitForNnueSelection = vi.fn(
            () =>
                new Promise<{ sente: NnueSelection; gote: NnueSelection }>((resolve) => {
                    decide = resolve;
                }),
        );
        const params = {
            positionRef: { current: position },
            navigation: { state: { currentPly: 0 }, tree: createKifuTree(position, "startpos") },
            positionReady: true,
            isPaused: false,
            isEditMode: false,
            sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "builtin" } },
            engineOptions: [{ id: "builtin", kind: "internal" }],
            senteNnueSelection: RAMU,
            goteNnueSelection: RAMU,
            ensureMatchNnue,
            waitForNnueSelection,
            setMessage: vi.fn(),
        } as unknown as Parameters<typeof useGameControls>[0];
        const { result } = renderHook(() => useGameControls(params));

        let started: Promise<void> = Promise.resolve();
        act(() => {
            started = result.current.resumeAutoPlay();
        });
        await Promise.resolve();
        expect(ensureMatchNnue).not.toHaveBeenCalled();
        await act(async () => {
            decide({ sente: COCO, gote: COCO });
            await started;
        });
        expect(waitForNnueSelection).toHaveBeenCalledWith(["gote"]);
        expect(ensureMatchNnue).toHaveBeenCalledWith([COCO], expect.any(AbortSignal));
    });

    it("自動の選択を待つ間に開始をやめたら、選択が決まるのを待たずに終え、確認も開かない", async () => {
        const position = createInitialPositionState();
        const ensureMatchNnue = vi.fn(async () => true);
        const params = {
            positionRef: { current: position },
            navigation: { state: { currentPly: 0 }, tree: createKifuTree(position, "startpos") },
            positionReady: true,
            isPaused: true,
            isEditMode: false,
            sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "builtin" } },
            engineOptions: [{ id: "builtin", kind: "internal" }],
            senteNnueSelection: { presetKey: "ramu", nnueId: null },
            goteNnueSelection: { presetKey: "ramu", nnueId: null },
            ensureMatchNnue,
            waitForNnueSelection: () => new Promise<never>(() => {}),
            stopAllEngines: vi.fn(async () => {}),
            prepareEngines: vi.fn(async () => true),
            setMessage: vi.fn(),
        } as unknown as Parameters<typeof useGameControls>[0];
        const { result } = renderHook(() => useGameControls(params));

        let resuming: Promise<void> = Promise.resolve();
        await act(async () => {
            resuming = result.current.resumeAutoPlay();
        });
        await act(async () => {
            await result.current.cancelPendingStart();
        });
        await resuming;
        expect(ensureMatchNnue).not.toHaveBeenCalled();
        expect(params.prepareEngines).not.toHaveBeenCalled();
    });

    it("内蔵AIを使わない対局は、自動の選択を待たずに始める", async () => {
        const position = createInitialPositionState();
        const ensureMatchNnue = vi.fn(async () => false);
        const waitForNnueSelection = vi.fn(() => new Promise<never>(() => {}));
        const params = {
            positionRef: { current: position },
            navigation: { state: { currentPly: 0 }, tree: createKifuTree(position, "startpos") },
            positionReady: true,
            isPaused: false,
            isEditMode: false,
            sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "usi" } },
            engineOptions: [{ id: "usi", kind: "external" }],
            senteNnueSelection: { presetKey: "ramu", nnueId: null },
            goteNnueSelection: { presetKey: "ramu", nnueId: null },
            ensureMatchNnue,
            waitForNnueSelection,
            setMessage: vi.fn(),
        } as unknown as Parameters<typeof useGameControls>[0];
        const { result } = renderHook(() => useGameControls(params));

        await act(async () => {
            await result.current.resumeAutoPlay();
        });
        expect(waitForNnueSelection).not.toHaveBeenCalled();
        expect(ensureMatchNnue).toHaveBeenCalledWith([], expect.any(AbortSignal));
    });
});

import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

function renderControls() {
    const position: PositionState = {
        board: createInitialBoard(),
        hands: createEmptyHands(),
        turn: "sente",
        ply: 1,
    };
    const startTicking = vi.fn();
    const setIsMatchRunning = vi.fn();
    const props = {
        position,
        positionRef: { current: position },
        navigation: {
            state: { currentPly: 0 },
            reset: vi.fn(),
        } as unknown as UseKifuNavigationResult,
        isMatchRunning: false,
        isPaused: false,
        isEditMode: false,
        positionReady: true,
        startSfen: "startpos",
        passRightsSettings: { enabled: false, senteInitialCount: 0, goteInitialCount: 0 },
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
        prepareEngines: vi.fn(async () => true),
        ensureMatchNnue: vi.fn(async () => true),
        clearLegalCache: vi.fn(),
        refreshStartSfen: vi.fn(async () => "startpos"),
        setIsMatchRunning,
        setIsPaused: vi.fn(),
        setIsEditMode: vi.fn(),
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
        setEditTool: vi.fn(),
        setEditPromoted: vi.fn(),
        setEditOwner: vi.fn(),
        setEditPieceType: vi.fn(),
    } as unknown as Parameters<typeof useGameControls>[0];
    const hook = renderHook(() => useGameControls(props));
    return { hook, startTicking, setIsMatchRunning };
}

describe("starting a match from a hidden tab", () => {
    afterEach(() => setVisibility("visible"));

    it("starts the clock only after the tab comes back", async () => {
        const { hook, startTicking, setIsMatchRunning } = renderControls();
        setVisibility("hidden");
        let starting: Promise<void> = Promise.resolve();
        await act(async () => {
            starting = hook.result.current.resumeAutoPlay();
        });
        expect(startTicking).not.toHaveBeenCalled();
        expect(setIsMatchRunning).not.toHaveBeenCalled();

        await act(async () => {
            setVisibility("visible");
            await starting;
        });
        expect(setIsMatchRunning).toHaveBeenCalledWith(true);
        expect(startTicking).toHaveBeenCalledWith("sente");
    });

    it("does not start when the screen is left while waiting", async () => {
        const { hook, startTicking, setIsMatchRunning } = renderControls();
        setVisibility("hidden");
        let starting: Promise<void> = Promise.resolve();
        await act(async () => {
            starting = hook.result.current.resumeAutoPlay();
        });
        hook.unmount();
        setVisibility("visible");
        await starting;
        expect(setIsMatchRunning).not.toHaveBeenCalled();
        expect(startTicking).not.toHaveBeenCalled();
    });

    it("does not start when the match is paused while waiting", async () => {
        const { hook, startTicking } = renderControls();
        setVisibility("hidden");
        let starting: Promise<void> = Promise.resolve();
        await act(async () => {
            starting = hook.result.current.resumeAutoPlay();
        });
        await act(async () => {
            await hook.result.current.pauseAutoPlay();
            setVisibility("visible");
            await starting;
        });
        expect(startTicking).not.toHaveBeenCalled();
    });
});

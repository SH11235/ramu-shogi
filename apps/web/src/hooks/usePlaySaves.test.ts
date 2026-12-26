import type { PlayRecord } from "@shogi/ui/record/play";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readLocalGame } from "../lib/localGames";
import { usePlaySaves } from "./usePlaySaves";

beforeEach(() => localStorage.clear());
afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
});

const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
const finishedGame = {
    id: "game-a",
    startedAt: 1,
    startSfen: "startpos",
    moves: [{ usi: "7g7f" }],
    startPly: 0,
    sides: { sente: { role: "human" }, gote: { role: "human" } },
    players: { sente: "あなた", gote: "あなた" },
    nnue: { sente: { presetKey: null, nnueId: null }, gote: { presetKey: null, nnueId: null } },
    timeSettings: { sente: time, gote: time },
    searchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
    engineThreads: { sente: 0, gote: 0 },
    clocks: { sente: { mainMs: 0, byoyomiMs: 0 }, gote: { mainMs: 0, byoyomiMs: 0 } },
    hintCount: 0,
    result: { winner: "sente", reason: { kind: "resignation", loser: "gote" }, totalMoves: 1 },
} as unknown as PlayRecord;

it("結果の画面を出している間だけ、端末に残した終局までの対局を渡す", () => {
    const { result } = renderHook(() => usePlaySaves());
    act(() => result.current.saves.onChange({ ...finishedGame, result: null }));
    expect(result.current.savedFinishedGame()).toBeNull();
    act(() => result.current.saves.onChange(finishedGame));
    expect(result.current.savedFinishedGame()?.record).toEqual(finishedGame);
    act(() => result.current.onLeaveMatch());
    expect(result.current.savedFinishedGame()).toBeNull();
});

it("終局を端末に残せず途中までの記録しか無ければ、残した対局として渡さない", () => {
    const { result } = renderHook(() => usePlaySaves());
    act(() => result.current.saves.onChange({ ...finishedGame, result: null }));
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
    });
    act(() => result.current.saves.onChange(finishedGame));
    expect(readLocalGame("game-a")?.record.result).toBeNull();
    expect(result.current.savedFinishedGame()).toBeNull();
});

it.each([
    ["最初の局面から", { startPly: 0, moves: [] }],
    ["読み込んだ局面から", { startPly: 1, moves: [{ usi: "7g7f" }] }],
])("%s 1 手も指さずに終えた対局は、端末に残さず、結果の画面へ戻るためにだけ持つ", (_, start) => {
    const { result } = renderHook(() => usePlaySaves());
    const resigned = { ...finishedGame, ...start } as PlayRecord;
    act(() => result.current.saves.onChange(resigned));
    expect(result.current.saves.saved).toBe(false);
    expect(readLocalGame("game-a")).toBeNull();
    expect(result.current.savedFinishedGame()).toBeNull();
    expect(result.current.finishedRecord()).toEqual(resigned);
});

it("結果の画面を出している対局だけを、戻る先にする", () => {
    const { result } = renderHook(() => usePlaySaves());
    expect(result.current.finishedRecord()).toBeNull();
    act(() => result.current.saves.onChange({ ...finishedGame, result: null }));
    expect(result.current.finishedRecord()).toBeNull();
    act(() => result.current.saves.onChange(finishedGame));
    expect(result.current.finishedRecord()).toEqual(finishedGame);
    act(() => result.current.onLeaveMatch());
    expect(result.current.finishedRecord()).toBeNull();
});

it("端末に残せなかった対局も、戻ってきたら 1 度だけ渡し、続けて定跡へ移っても戻れる", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
    });
    const { result: before } = renderHook(() => usePlaySaves());
    act(() => before.current.saves.onChange(finishedGame));
    expect(before.current.saves.saved).toBe(false);
    const record = before.current.finishedRecord();
    if (!record) throw new Error("戻る先が無い");
    const { result } = renderHook(() => usePlaySaves({ record, ply: 1 }));
    const { finished } = result.current.saves;
    expect(finished?.ply).toBe(1);
    act(() => expect(finished?.onShow()).toEqual(finishedGame));
    expect(result.current.saves.finished).toBeNull();
    expect(result.current.finishedRecord()).toEqual(finishedGame);
});

it("指している間は、1 手ごとに残した対局を読み直さない", async () => {
    const { result } = renderHook(() => usePlaySaves());
    await act(async () => {});
    act(() => result.current.saves.onChange({ ...finishedGame, result: null }));
    const read = vi.spyOn(Storage.prototype, "getItem");
    await act(async () => window.dispatchEvent(new Event("ramu-local-games")));
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
});

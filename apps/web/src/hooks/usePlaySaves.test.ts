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

it("終えた対局の画面から作った研究ノートを、その対局に付ける", () => {
    const { result } = renderHook(() => usePlaySaves());
    act(() => result.current.saves.onChange(finishedGame));
    act(() => result.current.onStudyCreated("study-a"));
    expect(readLocalGame("game-a")?.study?.id).toBe("study-a");
});

it("設定に戻った後に作った研究ノートは、前に終えた対局に付けない", () => {
    const { result } = renderHook(() => usePlaySaves());
    act(() => result.current.saves.onChange(finishedGame));
    act(() => result.current.onLeaveMatch());
    act(() => result.current.onStudyCreated("study-of-another-position"));
    expect(readLocalGame("game-a")).not.toBeNull();
    expect(readLocalGame("game-a")?.study?.id).toBeUndefined();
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

import type { PlayRecord } from "@shogi/ui/record/play";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLocalGame, saveLocalGame } from "../lib/localGames";
import { usePlaySaves } from "./usePlaySaves";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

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

it("研究ノートにするのは、結果を見ている対局だけ", () => {
    const { result } = renderHook(usePlaySaves);
    act(() => result.current.onPhaseChange("playing"));
    act(() => result.current.saves.onChange(finishedGame));
    act(() => result.current.onPhaseChange("finished"));
    expect(result.current.finishedGame()?.record.id).toBe("game-a");
    act(() => result.current.onPhaseChange("setup"));
    expect(result.current.finishedGame()).toBeNull();
    expect(readLocalGame("game-a")).not.toBeNull();
});

describe("研究ノートから戻ったとき", () => {
    beforeEach(() => {
        saveLocalGame(finishedGame);
        window.history.replaceState({ finishedGameId: "game-a", key: "k" }, "");
    });
    afterEach(() => window.history.replaceState(null, ""));

    it.each(["playing", "setup"] as const)(
        "終えた対局の結果を開き、次の段階（%s）へ進んだら履歴から外す",
        (next) => {
            const { result } = renderHook(usePlaySaves);
            act(() => result.current.onPhaseChange("setup"));
            expect(result.current.saves.finished?.id).toBe("game-a");
            expect(result.current.finishedGame()).toBeNull();
            act(() => result.current.onPhaseChange("finished"));
            expect(result.current.finishedGame()?.record.id).toBe("game-a");
            expect(window.history.state.finishedGameId).toBe("game-a");
            act(() => result.current.onPhaseChange(next));
            expect(window.history.state).toEqual({ key: "k" });
        },
    );

    it("消えた対局と指しかけの対局は開かない", () => {
        saveLocalGame({ ...finishedGame, result: null });
        expect(renderHook(usePlaySaves).result.current.saves.finished).toBeNull();
        localStorage.clear();
        expect(renderHook(usePlaySaves).result.current.saves.finished).toBeNull();
    });
});

it("指している間は、1 手ごとに残した対局を読み直さない", async () => {
    const { result } = renderHook(usePlaySaves);
    await act(async () => {});
    act(() => result.current.saves.onChange({ ...finishedGame, result: null }));
    const read = vi.spyOn(Storage.prototype, "getItem");
    await act(async () => window.dispatchEvent(new Event("ramu-local-games")));
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
});

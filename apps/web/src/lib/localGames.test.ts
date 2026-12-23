import type { PlayRecord } from "@shogi/ui/record/play";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    latestUnfinishedGame,
    listLocalGames,
    MAX_LOCAL_GAMES,
    readLocalGame,
    removeLocalGame,
    saveLocalGame,
    setLocalGameStudy,
    subscribeLocalGames,
} from "./localGames";

const TIME = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
const NNUE = { presetKey: null, nnueId: null };
const RESIGNED = {
    winner: "gote",
    reason: { kind: "resignation", loser: "sente" },
    totalMoves: 1,
} as const;

const recordOf = (id: string, overrides: Partial<PlayRecord> = {}): PlayRecord => ({
    id,
    startedAt: 1,
    startSfen: "startpos",
    moves: [{ usi: "7g7f", elapsedMs: 1200 }],
    startPly: 0,
    sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
    players: { sente: "あなた", gote: "簡易AI" },
    nnue: { sente: NNUE, gote: NNUE },
    timeSettings: { sente: TIME, gote: TIME },
    searchLimits: { sente: { kind: "clock" }, gote: { kind: "nodes", nodes: 1000 } },
    engineThreads: { sente: 0, gote: 0 },
    clocks: { sente: { mainMs: 0, byoyomiMs: 0 }, gote: { mainMs: 0, byoyomiMs: 0 } },
    hintCount: 0,
    result: null,
    ...overrides,
});
const keyOf = (id: string) => `ramu-local-game:${id}`;

describe("localGames", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000 });
        localStorage.clear();
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });
    const saveAt = (now: number, record: PlayRecord) => {
        vi.setSystemTime(now);
        return saveLocalGame(record);
    };

    it("lists the saved games newest first and keeps the study made from one across saves", () => {
        saveAt(1_000, recordOf("a"));
        saveAt(2_000, recordOf("b"));
        setLocalGameStudy(recordOf("a"), "study-1");
        saveAt(3_000, recordOf("a", { result: RESIGNED }));
        expect(listLocalGames().map(({ record }) => record.id)).toEqual(["a", "b"]);
        expect(readLocalGame("a")).toMatchObject({ study: { id: "study-1" }, updatedAt: 3_000 });
    });

    it("drops the oldest game once the limit is reached, finished or not", async () => {
        saveAt(1_000, recordOf("g0"));
        for (let i = 1; i <= MAX_LOCAL_GAMES; i++) {
            saveAt(1_000 + i, recordOf(`g${i}`, { result: RESIGNED }));
        }
        await vi.advanceTimersByTimeAsync(0);
        const ids = listLocalGames().map(({ record }) => record.id);
        expect(ids).toHaveLength(MAX_LOCAL_GAMES);
        expect(ids).not.toContain("g0");
        expect(ids[0]).toBe(`g${MAX_LOCAL_GAMES}`);
    });

    it("keeps an old game that is being played in some tab when the limit is reached", async () => {
        vi.stubGlobal("navigator", {
            locks: { query: async () => ({ held: [{ name: keyOf("g0") }] }) },
        });
        for (let i = 0; i <= MAX_LOCAL_GAMES; i++) saveAt(1_000 + i, recordOf(`g${i}`));
        await vi.advanceTimersByTimeAsync(0);
        const ids = listLocalGames().map(({ record }) => record.id);
        expect(ids).toHaveLength(MAX_LOCAL_GAMES);
        expect(ids).toContain("g0");
        expect(ids).not.toContain("g1");
    });

    it("skips broken values and values written by another version", () => {
        saveAt(1_000, recordOf("ok"));
        localStorage.setItem(keyOf("broken"), "{");
        localStorage.setItem(
            keyOf("future"),
            JSON.stringify({ v: 2, record: recordOf("future"), updatedAt: 9 }),
        );
        localStorage.setItem(
            keyOf("bad-move"),
            JSON.stringify({
                v: 1,
                record: { ...recordOf("bad-move"), moves: [null] },
                updatedAt: 9,
            }),
        );
        expect(listLocalGames().map(({ record }) => record.id)).toEqual(["ok"]);
    });

    it("offers only the last game, and only while it is unfinished", () => {
        saveAt(1_000, recordOf("old"));
        expect(latestUnfinishedGame()?.record.id).toBe("old");
        saveAt(2_000, recordOf("new", { result: RESIGNED }));
        expect(latestUnfinishedGame()).toBeNull();
    });

    it("gives up old games when the storage is full, and reports failure when that is not enough", () => {
        saveAt(1_000, recordOf("unfinished"));
        for (let i = 0; i < 7; i++) saveAt(2_000 + i, recordOf(`g${i}`, { result: RESIGNED }));
        const ids = () => listLocalGames().map(({ record }) => record.id);
        const setItem = window.localStorage.setItem.bind(window.localStorage);
        const spy = vi.spyOn(window.localStorage, "setItem");
        const full = () => {
            throw new DOMException("full", "QuotaExceededError");
        };
        spy.mockImplementationOnce(full).mockImplementationOnce(full);
        expect(saveAt(9_000, recordOf("latest"))).toBe(true);
        expect(ids()).toEqual(["latest", "g6", "g5", "g4", "g3", "g2", "unfinished"]);

        const kept = ids();
        spy.mockImplementation((key, value) =>
            key === keyOf("lost") ? full() : setItem(key, value),
        );
        expect(saveAt(10_000, recordOf("lost"))).toBe(false);
        expect(ids()).toEqual(kept);
    });

    it("tells listeners about changes here and in other tabs", () => {
        const listener = vi.fn();
        const unsubscribe = subscribeLocalGames(listener);
        saveLocalGame(recordOf("a"));
        removeLocalGame("a");
        window.dispatchEvent(new StorageEvent("storage", { key: keyOf("b") }));
        window.dispatchEvent(new StorageEvent("storage", { key: "unrelated" }));
        expect(listener).toHaveBeenCalledTimes(3);
        unsubscribe();
    });
});

import { getCurrentNode, getMovesToCurrent } from "@shogi/app-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type PlayRecord, parsePlayRecord, playRecordNames, playRecordTree } from "./playRecord";

const validateMovesStrict = vi.hoisted(() => vi.fn());

vi.mock("@shogi/app-core", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@shogi/app-core")>();
    return {
        ...actual,
        getPositionService: () => ({
            parseSfen: async () => ({
                board: actual.createInitialBoard(),
                hands: actual.createEmptyHands(),
                turn: "sente",
                ply: 1,
            }),
            validateMovesStrict,
        }),
    };
});

const TIME = { mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true };
const RECORD: PlayRecord = {
    id: "a",
    startedAt: 1,
    startSfen: "startpos",
    moves: [
        { usi: "7g7f", elapsedMs: 1500 },
        { usi: "3c3d", search: { depth: 12, scoreCp: 40, pv: ["3c3d", "2g2f"] } },
    ],
    startPly: 0,
    sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
    players: { sente: "あなた", gote: "RAMU" },
    nnue: {
        sente: { presetKey: null, nnueId: null },
        gote: { presetKey: "ramu", nnueId: null },
    },
    timeSettings: { sente: TIME, gote: TIME },
    searchLimits: { sente: { kind: "clock" }, gote: { kind: "depth", depth: 10 } },
    engineThreads: { sente: 0, gote: 4 },
    clocks: {
        sente: { mainMs: 500_000, byoyomiMs: 30_000 },
        gote: { mainMs: 600_000, byoyomiMs: 30_000 },
    },
    hintCount: 1,
    result: null,
};

describe("parsePlayRecord", () => {
    it("accepts what was saved after a JSON round trip", () => {
        expect(parsePlayRecord(JSON.parse(JSON.stringify(RECORD)))).toEqual(RECORD);
    });

    it.each([
        ["no moves", { moves: undefined }],
        ["a start after the last move", { startPly: 3 }],
        ["an unknown role", { sides: { ...RECORD.sides, gote: { role: "ghost" } } }],
        ["a missing clock", { clocks: { sente: RECORD.clocks.sente } }],
        ["a negative clock", { clocks: { ...RECORD.clocks, gote: { mainMs: -1, byoyomiMs: 0 } } }],
        ["an unknown ending", { result: { winner: null, reason: { kind: "?" }, totalMoves: 2 } }],
    ])("rejects %s", (_, broken) => {
        expect(parsePlayRecord({ ...RECORD, ...broken })).toBeNull();
    });
});

describe("playRecordTree", () => {
    beforeEach(() => {
        validateMovesStrict.mockImplementation(async (_: string, moves: string[]) => ({
            appliedCount: moves.length,
        }));
    });

    it("refuses a line the rules reject, such as a move by the wrong side", async () => {
        validateMovesStrict.mockResolvedValue({ appliedCount: 0, error: "illegal" });
        await expect(playRecordTree({ ...RECORD, moves: [{ usi: "3c3d" }] })).rejects.toThrow();
        expect(validateMovesStrict).toHaveBeenLastCalledWith("startpos", ["3c3d"], {});
    });

    it("rebuilds the line with the time and the AI's reading of each move", async () => {
        const tree = await playRecordTree(RECORD);
        expect(getMovesToCurrent(tree)).toEqual(["7g7f", "3c3d"]);
        expect(getCurrentNode(tree).searchStats).toEqual(RECORD.moves[1].search);
        expect([...tree.nodes.values()].find((node) => node.ply === 1)?.elapsedMs).toBe(1500);
    });

    it("fails instead of returning a shortened game", async () => {
        await expect(
            playRecordTree({ ...RECORD, moves: [{ usi: "7g7f" }, { usi: "5e5d" }] }),
        ).rejects.toThrow();
    });
});

describe("playRecordNames", () => {
    it("uses the display language for people and the built-in AI, and the saved name for other AIs", () => {
        expect(playRecordNames(RECORD)).toEqual({ sente: "あなた", gote: "RAMU" });
        const { sides } = RECORD;
        expect(
            playRecordNames({ ...RECORD, sides: { sente: sides.sente, gote: sides.sente } }),
        ).toEqual({ sente: "先手", gote: "後手" });
    });
});

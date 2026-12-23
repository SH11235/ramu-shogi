import type { MoveSearchStats } from "@shogi/app-core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayRecord } from "../../../record/playRecord";
import { PlayRecordReview } from "./PlayRecordReview";

const validateMovesStrict = vi.hoisted(() => vi.fn());

vi.mock("@shogi/app-core", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@shogi/app-core")>();
    return {
        ...actual,
        getPositionService: () => ({
            parseSfen: async () => actual.createInitialPositionState(),
            validateMovesStrict,
        }),
    };
});

let stacked = false;

beforeEach(() => {
    stacked = false;
    validateMovesStrict.mockImplementation(async (_sfen: string, moves: string[]) => ({
        appliedCount: moves.length,
    }));
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: stacked,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
    }));
});

const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
const noFile = { presetKey: null, nnueId: null };

function recordOf(
    moves: [string, MoveSearchStats?][],
    result: PlayRecord["result"] = {
        winner: "gote",
        reason: { kind: "resignation", loser: "sente" },
        totalMoves: moves.length,
    },
): PlayRecord {
    return {
        id: "g",
        startedAt: 0,
        startSfen: "startpos",
        moves: moves.map(([usi, search]) => ({ usi, elapsedMs: 1000, search })),
        startPly: 0,
        sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
        players: { sente: "あなた", gote: "簡易AI" },
        nnue: { sente: noFile, gote: noFile },
        timeSettings: { sente: time, gote: time },
        searchLimits: { sente: { kind: "clock" }, gote: { kind: "nodes", nodes: 1000 } },
        engineThreads: { sente: 0, gote: 0 },
        clocks: { sente: { mainMs: 0, byoyomiMs: 0 }, gote: { mainMs: 0, byoyomiMs: 0 } },
        hintCount: 0,
        result,
    };
}

const MOVES: [string, MoveSearchStats?][] = [
    ["7g7f"],
    ["3c3d", { depth: 12, nodes: 50_000, scoreCp: 77, pv: ["3c3d", "2g2f"] }],
    ["2g2f"],
];

async function renderReview(record: PlayRecord) {
    render(<PlayRecordReview record={record} heading={null} actions={null} details={null} />);
    await screen.findByText(/^3\/3/);
}

const currentMove = () =>
    screen.getByRole("list", { name: "棋譜" }).querySelector('[aria-current="true"]')?.textContent;

describe("PlayRecordReview", () => {
    it("最後の局面から開き、ボタン・キー・一覧で局面を送れる", async () => {
        await renderReview(recordOf(MOVES));
        expect(currentMove()).toContain("2六歩");

        fireEvent.click(screen.getByRole("button", { name: "1手戻る" }));
        expect(currentMove()).toContain("3四歩");
        fireEvent.keyDown(document.body, { key: "ArrowLeft" });
        expect(currentMove()).toContain("7六歩");
        fireEvent.keyDown(document.body, { key: "Home" });
        fireEvent.keyDown(document.body, { key: "ArrowLeft" });
        expect(currentMove()).toBeUndefined();
        expect(screen.getByText(/^0\/3/)).toBeTruthy();
        fireEvent.keyDown(document.body, { key: "End" });
        expect(currentMove()).toContain("2六歩");
        fireEvent.click(screen.getByRole("button", { name: /7六歩/ }));
        expect(screen.getByText(/^1\/3/)).toBeTruthy();
    });

    it("終局した対局では、AI が指した手にだけその手の評価値を出す", async () => {
        await renderReview(recordOf(MOVES));
        const reading = within(screen.getByRole("region", { name: "AI の読み" }));
        expect(reading.getByRole("heading").textContent).toContain("3手目");
        expect(reading.getByText("—")).toBeTruthy();

        fireEvent.keyDown(document.body, { key: "ArrowLeft" });
        expect(reading.getByRole("heading").textContent).toContain("2手目");
        expect(reading.queryByText("—")).toBeNull();
        expect(reading.getByText("-77")).toBeTruthy();
    });

    it("引き継いだ棋譜の手の評価値は、読みの欄にも一覧にも出さない", async () => {
        const moves: typeof MOVES = [
            ...MOVES,
            ["8c8d", { depth: 10, nodes: 40_000, scoreCp: 30, pv: ["8c8d"] }],
        ];
        render(
            <PlayRecordReview
                record={{ ...recordOf(moves), startPly: 2 }}
                heading={null}
                actions={null}
                details={null}
            />,
        );
        await screen.findByText(/^4\/4/);
        expect(screen.getAllByText("-30")).toHaveLength(2);
        fireEvent.click(screen.getByRole("button", { name: /3四歩/ }));
        expect(screen.queryByText("-77")).toBeNull();
    });

    it("人が続きを指せる対局では、評価値を出さない", async () => {
        await renderReview(recordOf(MOVES, null));
        expect(screen.queryByRole("region", { name: "AI の読み" })).toBeNull();
        expect(screen.queryByText("評価値")).toBeNull();
        expect(screen.queryByText(/[+-]77/)).toBeNull();
    });

    it("スマホでも、指しかけの対局の帯に評価値を出さない", async () => {
        stacked = true;
        await renderReview(recordOf(MOVES, null));
        fireEvent.keyDown(document.body, { key: "ArrowLeft" });
        expect(screen.getByText(/^2\/3/)).toBeTruthy();
        expect(screen.queryByText(/[+-]77/)).toBeNull();
    });

    it("見ている間に手順が短くなったら、残っている最後の局面を出す", async () => {
        const slots = { heading: null, actions: null, details: null };
        const { rerender } = render(<PlayRecordReview record={recordOf(MOVES, null)} {...slots} />);
        await screen.findByText(/^3\/3/);
        fireEvent.click(screen.getByRole("button", { name: /2六歩/ }));

        rerender(<PlayRecordReview record={recordOf(MOVES.slice(0, 1), null)} {...slots} />);
        expect(await screen.findByText(/^1\/1/)).toBeTruthy();
        expect(currentMove()).toContain("7六歩");
    });

    it("並べ直せない棋譜は、読み込めないことを知らせる", async () => {
        validateMovesStrict.mockResolvedValue({ appliedCount: 0, error: "illegal" });
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        render(
            <PlayRecordReview
                record={recordOf([["7g7c"]])}
                heading={null}
                actions={null}
                details={null}
            />,
        );
        expect((await screen.findByRole("alert")).textContent).toContain("読み込めませんでした");
        expect(error).toHaveBeenCalled();
    });
});

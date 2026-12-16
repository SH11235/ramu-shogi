import { describe, expect, it } from "vitest";
import { pairResults, playerResults, sprtVerdict } from "./matchResult";
import type { SelfplayAnalysis } from "./types";

const analysis = (sprt?: SelfplayAnalysis["sprt"], invalid = false): SelfplayAnalysis => ({
    engines: [
        { id: "base", games: 10, wins: 3, losses: 5, draws: 2 },
        { id: "new", games: 10, wins: 5, losses: 3, draws: 2 },
    ],
    head_to_head: [
        {
            engine_a: "base",
            engine_b: "new",
            done: 10,
            a_wins: 3,
            b_wins: 5,
            draws: 2,
            elo_diff: -70.4,
            elo_ci95: 180.2,
        },
    ],
    extra: { invalid, input_issues: [], completed_games: 10 },
    sprt,
});

const sprt = (
    decision: string,
    stopped?: { decision: string; pairs: number; llr: number },
): NonNullable<SelfplayAnalysis["sprt"]> => ({
    base: "base",
    test: "new",
    pairs: 5,
    llr: 0.4,
    lower: -2.94,
    upper: 2.94,
    decision,
    nelo: null,
    penta: { ll: 0, dl: 1, dd: 2, wl: 1, wd: 1, ww: 0 },
    stopped_at: stopped,
});

describe("対局の結果の表", () => {
    it("対局者は設定の並び順に並べ、得点率を勝ちと引き分けの半分から出す", () => {
        const rows = playerResults(analysis(), ["new", "base"]);
        expect(rows.map((row) => row.label)).toEqual(["new", "base"]);
        expect(rows[0].scorePercent).toBe(60);
        expect(rows[1].scorePercent).toBe(40);
    });

    it("Elo の差は、設定で先に並べた対局者から見た向きにそろえる", () => {
        expect(pairResults(analysis(), ["new", "base"])[0]).toMatchObject({
            subject: "new",
            opponent: "base",
            wins: 5,
            losses: 3,
            eloDiff: 70.4,
            eloCi95: 180.2,
        });
        expect(pairResults(analysis(), ["base", "new"])[0]).toMatchObject({
            subject: "base",
            eloDiff: -70.4,
        });
    });

    it("SPRT があれば、設定の並びに関わらず試す側から見た向きにする", () => {
        expect(pairResults(analysis(sprt("running")), ["base", "new"])[0].subject).toBe("new");
    });
});

describe("sprtVerdict", () => {
    it("打ち切った時点の判定を、最後まで回収した後の判定より優先する", () => {
        const stopped = { decision: "accept_h1", pairs: 4, llr: 2.95 };
        expect(sprtVerdict(analysis(sprt("running", stopped)), false)).toBe("accept_h1");
        expect(sprtVerdict(analysis(sprt("accept_h0")), false)).toBe("accept_h0");
    });

    it("決着していない完走は「決着していません」、途中までの記録には判定を付けない", () => {
        expect(sprtVerdict(analysis(sprt("running")), false)).toBe("running");
        expect(sprtVerdict(analysis(sprt("running")), true)).toBe("invalid");
        expect(sprtVerdict(analysis(sprt("invalid"), true), true)).toBe("invalid");
        expect(sprtVerdict(analysis(), false)).toBeNull();
    });
});

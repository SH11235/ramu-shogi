import { describe, expect, it } from "vitest";
import {
    pairResults,
    parseSelfplayAnalysis,
    playerResults,
    type SelfplayAnalysis,
    sprtVerdict,
} from "./matchResult";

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

/** `analyze_selfplay --json --sprt` の出力の形 (結果の表が使わない鍵も含む)。 */
const toolOutput = () => ({
    files: 1,
    progress: { done: 10, total: 10, percent: 100 },
    matchups: [
        {
            black: "base",
            white: "new",
            done: 5,
            total: 5,
            black_wins: 2,
            white_wins: 2,
            draws: 1,
            files: 1,
        },
    ],
    engines: [
        { id: "base", games: 10, wins: 3, losses: 5, draws: 2, win_rate: 0.3 },
        { id: "new", games: 10, wins: 5, losses: 3, draws: 2, win_rate: 0.5 },
    ],
    head_to_head: [
        {
            engine_a: "base",
            engine_b: "new",
            done: 10,
            a_wins: 3,
            b_wins: 5,
            draws: 2,
            a_win_rate: 0.3,
            elo_diff: null,
            elo_ci95: null,
        },
    ],
    extra: {
        reasons: { resign: 8, max_moves: 2 },
        average_plies: 120.5,
        black_win_rate_decisive: 0.5,
        white_win_rate_decisive: 0.5,
        completed_games: 10,
        draws: 2,
        error_games: 0,
        error_pairs: 0,
        retried_pairs: 0,
        exhausted_pairs: 0,
        invalid: false,
        input_issues: [],
        engine_timing: [],
    },
    sprt: {
        base: "base",
        test: "new",
        nelo0: 0,
        nelo1: 5,
        alpha: 0.05,
        beta: 0.05,
        pairs: 5,
        llr: 2.97,
        lower: -2.94,
        upper: 2.94,
        decision: "accept_h1",
        nelo: { value: 31.2, ci95: 40.1 },
        logistic_elo: { value: 70.4, ci95: 90.3 },
        penta: { ll: 0, dl: 1, dd: 1, wl: 1, wd: 1, ww: 1 },
        stopped_at: {
            base_label: "base",
            test_label: "new",
            nelo0: 0,
            nelo1: 5,
            alpha: 0.05,
            beta: 0.05,
            decision: "accept_h1",
            pairs: 4,
            llr: 2.95,
            penta: { ll: 0, dl: 1, dd: 1, wl: 0, wd: 1, ww: 1 },
        },
    },
});

describe("parseSelfplayAnalysis", () => {
    it("集計のツールの出力を、そのまま結果の表に使える形として受ける", () => {
        const parsed = parseSelfplayAnalysis(toolOutput());
        expect(parsed).not.toBeNull();
        if (!parsed) return;
        expect(playerResults(parsed, ["new", "base"])[0]).toMatchObject({ label: "new", wins: 5 });
        expect(pairResults(parsed, ["new", "base"])[0].eloDiff).toBeNull();
        expect(sprtVerdict(parsed, false)).toBe("accept_h1");
    });

    it("SPRT を使わない対局の出力には sprt が無い", () => {
        const { sprt: _sprt, ...plain } = toolOutput();
        expect(parseSelfplayAnalysis(plain)?.sprt).toBeUndefined();
    });

    it.each([
        ["null", null],
        ["対局が 1 局も無いときの空の配列", []],
        ["文字列", "text"],
        ["engines が無い", { ...toolOutput(), engines: undefined }],
        ["勝ち数が数でない", { ...toolOutput(), engines: [{ id: "a", games: "1" }] }],
        ["extra.invalid が無い", { ...toolOutput(), extra: { completed_games: 1 } }],
        ["sprt の形が違う", { ...toolOutput(), sprt: { base: "a" } }],
    ])("形の合わない値 (%s) は null にする", (_name, value) => {
        expect(parseSelfplayAnalysis(value)).toBeNull();
    });

    it("採否を出せない記録の invalid は、判定なしとして扱う", () => {
        const output = toolOutput();
        output.sprt.decision = "invalid";
        const { stopped_at: _stopped, ...sprtWithoutStop } = output.sprt;
        const parsed = parseSelfplayAnalysis({ ...output, sprt: sprtWithoutStop });
        expect(parsed && sprtVerdict(parsed, false)).toBe("invalid");
    });
});

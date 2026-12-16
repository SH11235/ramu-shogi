import { describe, expect, it } from "vitest";
import {
    liveMatchResults,
    pairResults,
    pairStanding,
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

describe("liveMatchResults", () => {
    // tournament が 3 エンジンの総当たりの途中で実際に書いた状態ファイルの metrics。
    const metrics = {
        "pair.0-1.draws": 0.0,
        "pair.0-1.games": 12.0,
        "pair.0-1.losses": 12.0,
        "pair.0-1.wins": 0.0,
        "pair.0-2.draws": 0.0,
        "pair.0-2.games": 12.0,
        "pair.0-2.losses": 6.0,
        "pair.0-2.wins": 6.0,
        "pair.1-2.draws": 0.0,
        "pair.1-2.games": 4.0,
        "pair.1-2.losses": 0.0,
        "pair.1-2.wins": 4.0,
    };

    it("組ごとの数を、対局者ごとの勝敗と組ごとの勝敗にする (勝ち負けは番号の小さい側から)", () => {
        const live = liveMatchResults({ ...metrics, sprt_llr: 1.2 }, ["a", "b", "c"]);
        expect(live?.players).toEqual([
            { label: "a", games: 24, wins: 6, losses: 18, draws: 0, scorePercent: 25 },
            { label: "b", games: 16, wins: 16, losses: 0, draws: 0, scorePercent: 100 },
            { label: "c", games: 16, wins: 6, losses: 10, draws: 0, scorePercent: 37.5 },
        ]);
        expect(
            live?.pairs.map((pair) => [pair.subject, pair.opponent, pair.wins, pair.losses]),
        ).toEqual([
            ["a", "b", 0, 12],
            ["a", "c", 6, 6],
            ["b", "c", 4, 0],
        ]);
        expect(live?.pairs.every((pair) => pair.eloDiff === null)).toBe(true);
    });

    it("まだ 1 組もそろっていなくても 0 で出し、得点率は出さない", () => {
        const live = liveMatchResults(
            { "pair.0-1.wins": 0, "pair.0-1.losses": 0, "pair.0-1.draws": 0, "pair.0-1.games": 0 },
            ["new", "base"],
        );
        expect(live?.players).toEqual([
            { label: "new", games: 0, wins: 0, losses: 0, draws: 0, scorePercent: null },
            { label: "base", games: 0, wins: 0, losses: 0, draws: 0, scorePercent: null },
        ]);
    });

    it("組の鍵が 1 つも無い実行では null (1 局だけ・古いツール)", () => {
        expect(liveMatchResults({ sprt_llr: 1.2, sprt_llr_lower: -2.94 }, ["a", "b"])).toBeNull();
        expect(liveMatchResults({}, [])).toBeNull();
    });

    it("呼び名の分からない番号は、番号で出す", () => {
        const live = liveMatchResults({ "pair.0-1.wins": 1 }, ["only"]);
        expect(live?.players.map((player) => player.label)).toEqual(["only", "2"]);
    });
});

describe("pairStanding", () => {
    const pair = (eloDiff: number | null, eloCi95: number | null) => ({
        subject: "new",
        opponent: "base",
        games: 10,
        wins: 5,
        losses: 3,
        draws: 2,
        eloDiff,
        eloCi95,
    });

    it("Elo の差が 95% の誤差を超えたときだけ、強い・弱いと言う", () => {
        expect(pairStanding(pair(27.9, 31.2))).toBe("within_error");
        expect(pairStanding(pair(-27.9, 31.2))).toBe("within_error");
        expect(pairStanding(pair(31.2, 31.2))).toBe("within_error");
        expect(pairStanding(pair(40, 31.2))).toBe("ahead");
        expect(pairStanding(pair(-40, 31.2))).toBe("behind");
    });

    it("差か誤差が無ければ判定しない", () => {
        expect(pairStanding(pair(null, 31.2))).toBeNull();
        expect(pairStanding(pair(40, null))).toBeNull();
    });
});

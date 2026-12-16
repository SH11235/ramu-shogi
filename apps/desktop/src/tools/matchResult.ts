/** `analyze_selfplay --json` の出力のうち、結果の表に使う部分。 */
export interface SelfplayAnalysis {
    engines: { id: string; games: number; wins: number; losses: number; draws: number }[];
    /** 対局者の呼び名の辞書順の組。Elo の差は `engine_a` から見た値。 */
    head_to_head: {
        engine_a: string;
        engine_b: string;
        done: number;
        a_wins: number;
        b_wins: number;
        draws: number;
        elo_diff: number | null;
        elo_ci95: number | null;
    }[];
    extra: { invalid: boolean; input_issues: string[]; completed_games: number };
    /** SPRT の集計。値は試す側 (`test`) から見たもの。SPRT を使わない対局には無い。 */
    sprt?: {
        base: string;
        test: string;
        pairs: number;
        llr: number;
        lower: number;
        upper: number;
        /**
         * 最後まで回収した後の判定 (`accept_h1`・`accept_h0`・`running`)。採否を出せない記録
         * (途中までの対局・読めない入力) では `invalid` で、そのときは `stopped_at` も無い。
         */
        decision: string;
        nelo: { value: number; ci95: number } | null;
        penta: { ll: number; dl: number; dd: number; wl: number; wd: number; ww: number };
        /** 最初に境界へ達した時点の集計。採否はこちらで決まる。 */
        stopped_at?: { decision: string; pairs: number; llr: number };
    };
}

type Shape = "string" | "number" | "boolean" | "number?" | "string[]";

function has(value: unknown, shape: Record<string, Shape>): boolean {
    if (typeof value !== "object" || value === null) return false;
    const record = value as Record<string, unknown>;
    return Object.entries(shape).every(([key, kind]) => {
        const field = record[key];
        if (kind === "number?") return field === null || typeof field === "number";
        if (kind === "string[]") {
            return Array.isArray(field) && field.every((item) => typeof item === "string");
        }
        return typeof field === kind;
    });
}

const COUNTS = { games: "number", wins: "number", losses: "number", draws: "number" } as const;

function isSprt(value: unknown): boolean {
    if (
        !has(value, {
            base: "string",
            test: "string",
            pairs: "number",
            llr: "number",
            lower: "number",
            upper: "number",
            decision: "string",
        })
    ) {
        return false;
    }
    const sprt = value as { nelo: unknown; penta: unknown; stopped_at?: unknown };
    return (
        (sprt.nelo === null || has(sprt.nelo, { value: "number", ci95: "number" })) &&
        has(sprt.penta, {
            ll: "number",
            dl: "number",
            dd: "number",
            wl: "number",
            wd: "number",
            ww: "number",
        }) &&
        (sprt.stopped_at === undefined ||
            has(sprt.stopped_at, { decision: "string", pairs: "number", llr: "number" }))
    );
}

/**
 * 集計のツールが出した JSON を、結果の表が使う形として確かめる。ツールの版が違って形が合わなければ
 * null を返す (合わない値のまま表を描かない)。
 */
export function parseSelfplayAnalysis(value: unknown): SelfplayAnalysis | null {
    if (typeof value !== "object" || value === null) return null;
    const record = value as Record<string, unknown>;
    const { engines, head_to_head: pairs, extra, sprt } = record;
    if (!Array.isArray(engines) || !Array.isArray(pairs)) return null;
    const valid =
        engines.every((engine) => has(engine, { id: "string", ...COUNTS })) &&
        pairs.every((pair) =>
            has(pair, {
                engine_a: "string",
                engine_b: "string",
                done: "number",
                a_wins: "number",
                b_wins: "number",
                draws: "number",
                elo_diff: "number?",
                elo_ci95: "number?",
            }),
        ) &&
        has(extra, { invalid: "boolean", input_issues: "string[]", completed_games: "number" }) &&
        (sprt === undefined || isSprt(sprt));
    return valid ? (value as SelfplayAnalysis) : null;
}

export interface PlayerResult {
    label: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    /** 得点率 (勝ち + 引き分けの半分) の百分率。対局が無ければ null。 */
    scorePercent: number | null;
}

// 集計の id には A(呼び名) のように記号が付くが、設定と SPRT は呼び名だけを持つ。
function engineLabel(id: string, order: readonly string[]): string {
    const name = /^[A-Z]\((.*)\)$/.exec(id)?.[1];
    return name && order.includes(name) ? name : id;
}

/** 対局者ごとの勝敗。設定の並び順に並べ、設定に無い呼び名は後ろに足す。 */
export function playerResults(
    analysis: SelfplayAnalysis,
    order: readonly string[],
): PlayerResult[] {
    const rank = (label: string) => {
        const index = order.indexOf(label);
        return index < 0 ? order.length : index;
    };
    return analysis.engines
        .map((engine) => ({ ...engine, id: engineLabel(engine.id, order) }))
        .sort((a, b) => rank(a.id) - rank(b.id))
        .map((engine) => ({
            label: engine.id,
            games: engine.games,
            wins: engine.wins,
            losses: engine.losses,
            draws: engine.draws,
            scorePercent:
                engine.games > 0 ? ((engine.wins + engine.draws / 2) / engine.games) * 100 : null,
        }));
}

export interface PairResult {
    /** Elo の差の主語になる側。 */
    subject: string;
    opponent: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    eloDiff: number | null;
    eloCi95: number | null;
}

/**
 * 組ごとの直接対決。集計は呼び名の辞書順で左の側から見た値で出るので、
 * 設定で先に並べた対局者 (SPRT なら試す側) から見た値に向きをそろえる。
 */
export function pairResults(analysis: SelfplayAnalysis, order: readonly string[]): PairResult[] {
    const test = analysis.sprt?.test;
    const rank = (label: string) => {
        if (label === test) return -1;
        const index = order.indexOf(label);
        return index < 0 ? order.length : index;
    };
    return analysis.head_to_head.map((pair) => {
        const a = engineLabel(pair.engine_a, order);
        const b = engineLabel(pair.engine_b, order);
        const keep = rank(a) <= rank(b);
        return {
            subject: keep ? a : b,
            opponent: keep ? b : a,
            games: pair.done,
            wins: keep ? pair.a_wins : pair.b_wins,
            losses: keep ? pair.b_wins : pair.a_wins,
            draws: pair.draws,
            eloDiff: pair.elo_diff === null ? null : keep ? pair.elo_diff : -pair.elo_diff,
            eloCi95: pair.elo_ci95,
        };
    });
}

export type SprtVerdict = "accept_h1" | "accept_h0" | "running" | "invalid";

/**
 * SPRT の判定。打ち切った時点の判定を優先する (その後に回収した対局を含む最終集計は、
 * 境界の内側へ戻って `running` になることがあるが、採否は打ち切った時点で決まっている)。
 * 途中までの記録からの集計には判定を付けない。
 */
export function sprtVerdict(analysis: SelfplayAnalysis, partial: boolean): SprtVerdict | null {
    const sprt = analysis.sprt;
    if (!sprt) return null;
    const decision = sprt.stopped_at?.decision ?? sprt.decision;
    if (decision === "accept_h1" || decision === "accept_h0") return decision;
    if (partial || analysis.extra.invalid || decision !== "running") return "invalid";
    return "running";
}

export interface LiveMatchResults {
    players: PlayerResult[];
    pairs: PairResult[];
}

const LIVE_PAIR_KEY = /^pair\.(\d+)-(\d+)\.(wins|losses|draws|games)$/;

/**
 * 対局中の勝敗。tournament が状態ファイルの `metrics` に載せる、組ごとの数
 * (`pair.<i>-<j>.wins` など。i・j は対局者の指定順の番号で、勝ち負けは i の側から見た数) を読む。
 * 鍵が 1 つも無い実行 (1 局だけ・組が多すぎる・古いツール) では null。
 */
export function liveMatchResults(
    metrics: Readonly<Record<string, number>>,
    labels: readonly string[],
): LiveMatchResults | null {
    const byPair = new Map<
        string,
        { first: number; second: number; counts: Record<string, number> }
    >();
    for (const [key, value] of Object.entries(metrics)) {
        const match = LIVE_PAIR_KEY.exec(key);
        if (!match) continue;
        const [first, second] = [Number(match[1]), Number(match[2])];
        const id = `${first}-${second}`;
        const pair = byPair.get(id) ?? { first, second, counts: {} };
        pair.counts[match[3]] = value;
        byPair.set(id, pair);
    }
    if (byPair.size === 0) return null;
    const label = (index: number) => labels[index] ?? String(index + 1);
    const totals = new Map<number, { wins: number; losses: number; draws: number }>();
    const add = (index: number, wins: number, losses: number, draws: number) => {
        const total = totals.get(index) ?? { wins: 0, losses: 0, draws: 0 };
        totals.set(index, {
            wins: total.wins + wins,
            losses: total.losses + losses,
            draws: total.draws + draws,
        });
    };
    const pairs: PairResult[] = [];
    for (const pair of [...byPair.values()].sort(
        (a, b) => a.first - b.first || a.second - b.second,
    )) {
        const { wins = 0, losses = 0, draws = 0 } = pair.counts;
        add(pair.first, wins, losses, draws);
        add(pair.second, losses, wins, draws);
        pairs.push({
            subject: label(pair.first),
            opponent: label(pair.second),
            games: wins + losses + draws,
            wins,
            losses,
            draws,
            eloDiff: null,
            eloCi95: null,
        });
    }
    const players = [...totals.entries()]
        .sort(([a], [b]) => a - b)
        .map(([index, total]) => {
            const games = total.wins + total.losses + total.draws;
            return {
                label: label(index),
                games,
                ...total,
                scorePercent: games > 0 ? ((total.wins + total.draws / 2) / games) * 100 : null,
            };
        });
    return { players, pairs };
}

/** Elo の差が、95% の誤差の範囲の外にあるか。主語の側が強ければ `ahead`、弱ければ `behind`。 */
export type PairStanding = "ahead" | "behind" | "within_error";

export function pairStanding(pair: PairResult): PairStanding | null {
    if (pair.eloDiff === null || pair.eloCi95 === null) return null;
    if (Math.abs(pair.eloDiff) <= pair.eloCi95) return "within_error";
    return pair.eloDiff > 0 ? "ahead" : "behind";
}

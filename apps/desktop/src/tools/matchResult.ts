import type { SelfplayAnalysis } from "./types";

export interface PlayerResult {
    label: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    /** 得点率 (勝ち + 引き分けの半分) の百分率。対局が無ければ null。 */
    scorePercent: number | null;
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
    return [...analysis.engines]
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
        const keep = rank(pair.engine_a) <= rank(pair.engine_b);
        return {
            subject: keep ? pair.engine_a : pair.engine_b,
            opponent: keep ? pair.engine_b : pair.engine_a,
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

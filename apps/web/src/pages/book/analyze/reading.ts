import type { StudyScore } from "@shogi/app-core";

/** 検討が読んだ 1 手。 */
export interface ReadMove {
    usi: string;
    /** プラスが先手良し。 */
    score: StudyScore;
    depth: number;
    /** `usi` の後に続く読み筋。 */
    pv: string[];
}

/** ある局面を読んだ結果。 */
export interface Reading {
    /** 手数を含まない SFEN。 */
    sfen: string;
    depth: number;
    /** 良い順。 */
    moves: ReadMove[];
    /** 画面に出す手。落ち着いた順で、上位から外れても、前に読んだ値のまま残る。 */
    placed: ReadMove[];
    /** まだ読み続けている。 */
    running: boolean;
}

/** `latest` の値に替え、落ち着いた手を後ろに足す。出した手は、消さず、順も変えない。 */
export function placeMoves(
    placed: readonly ReadMove[],
    latest: readonly ReadMove[],
    isSettled: (usi: string) => boolean,
): ReadMove[] {
    const found = new Map(latest.map((move) => [move.usi, move]));
    const kept = placed.map((move) => found.get(move.usi) ?? move);
    for (const { usi } of placed) found.delete(usi);
    return [...kept, ...[...found.values()].filter(({ usi }) => isSettled(usi))];
}

/**
 * 出している手の深さの、いちばん浅いものと深いもの。上位に入らない手は間を空けて読むので、上位の手より浅い。
 */
export function depthsOf({ placed }: Reading): [number, number] {
    const depths = placed.map(({ depth }) => depth);
    return [Math.min(...depths), Math.max(...depths)];
}

/** 詰みを評価値にしたときの、詰まされる手数 0 の値。 */
const MATE_VALUE = 32000;

/** 定跡に入れる評価値。プラスが先手良し。 */
export function bookValueOf(score: StudyScore): number {
    if (score.kind === "cp") return Math.round(score.value);
    const value = MATE_VALUE - (score.plies ?? 0);
    return score.winner === "sente" ? value : -value;
}

/**
 * 出している手を、出している値の良い順に並べる。同じ値なら `moves` の順。
 * 上位の手とは別に読んだ手の方が良い値になることがあり、`moves` の 1 位だけを見ると、並んだ数字と合わない。
 */
export function rankMoves({ sfen, moves, placed }: Reading): string[] {
    const sign = sfen.split(" ")[1] === "b" ? 1 : -1;
    const order = (usi: string) => {
        const index = moves.findIndex((move) => move.usi === usi);
        return index < 0 ? moves.length : index;
    };
    return placed
        .map(({ usi, score }) => ({ usi, worth: sign * bookValueOf(score), order: order(usi) }))
        .sort((a, b) => b.worth - a.worth || a.order - b.order)
        .map(({ usi }) => usi);
}

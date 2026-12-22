/**
 * 終局のまとめに出す「分かれ目」の手。
 *
 * 使うのは対局中に AI が読んだ評価値だけで、読み直しはしない。AI の評価値は自分の手番の局面にしか
 * 無いので、同じ AI の続けて 2 回の読みを比べ、その間に相手が指した手を分かれ目とする。AI 同士では
 * 間の相手の読みも使い、AI 自身の手と相手の手のうち、形勢が大きく動いた方にする。
 */

import type { GameResult, Player, StudyScore } from "@shogi/app-core";
import { studyScoreToSenteWinRate } from "@shogi/app-core";
import { type EngineSearchSummary, type KifMove, mateScoreSide } from "./kifFormat";

/** 先手の勝率相当の値（0〜1）がこれ以上動いた手だけを出す。研究ノートの「悪手」と同じ幅。 */
const MIN_SWING = 0.2;

export interface TurningPoint {
    move: KifMove;
    /** 指す前と、指した後に AI が読んだもの */
    before: EngineSearchSummary;
    after: EngineSearchSummary;
}

const moverOf = (move: KifMove): Player => move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote");

function senteWinRate({ scoreCp, scoreMate }: EngineSearchSummary): number | null {
    let score: StudyScore;
    if (scoreMate !== undefined) {
        score = { kind: "mate", winner: mateScoreSide(scoreMate), plies: null };
    } else if (scoreCp !== undefined && Number.isFinite(scoreCp)) {
        score = { kind: "cp", value: scoreCp };
    } else {
        return null;
    }
    return studyScoreToSenteWinRate(score);
}

/**
 * 勝った側へいちばん大きく形勢が動いた手。引き分けは、向きを問わずいちばん大きく動いた手。
 * 大きく動いた手が無い対局と、比べられる読みが無い対局では null。
 */
export function findTurningPoint(
    moves: readonly KifMove[],
    winner: GameResult["winner"],
    startPly = 0,
): TurningPoint | null {
    const byPly = new Map(moves.map((move) => [move.ply, move]));
    let found: TurningPoint | null = null;
    let largest = MIN_SWING;
    for (const later of moves) {
        const move = byPly.get(later.ply - 1);
        const earlier = byPly.get(later.ply - 2);
        if (!move || !earlier || earlier.ply <= startPly) continue;
        if (!earlier.engineSearch || !later.engineSearch) continue;
        if (moverOf(earlier) !== moverOf(later)) continue;
        const before = senteWinRate(earlier.engineSearch);
        const after = senteWinRate(later.engineSearch);
        if (before === null || after === null) continue;
        const direction = winner === null ? Math.sign(after - before) : winner === "sente" ? 1 : -1;
        const swing = (after - before) * direction;
        if (swing < largest || (found && swing === largest)) continue;
        largest = swing;
        const between = move.engineSearch ? senteWinRate(move.engineSearch) : null;
        const byEarlier =
            between !== null && (between - before) * direction > (after - between) * direction;
        found = {
            move: byEarlier ? earlier : move,
            before: earlier.engineSearch,
            after: later.engineSearch,
        };
    }
    return found;
}

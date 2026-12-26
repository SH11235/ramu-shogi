import {
    applyStudyMoveWithState,
    isStudyPassMove,
    normalizeStudyStartSfen,
    parseStudySfen,
} from "@shogi/app-core";
import type { BookHandoff } from "@shogi/ui";
import { type GivenRecord, isPlayable, lineOf } from "./record";

/** 渡された棋譜を、見ていた局面で開く形にする。定跡で引けない局面なら null。 */
export function handedRecord({ sfen, moves, ply, names }: BookHandoff): GivenRecord | null {
    let start = parseStudySfen(normalizeStudyStartSfen(sfen));
    let position = start;
    let line: string[] = [];
    let shown = 0;
    for (const [index, move] of moves.entries()) {
        const passes = isStudyPassMove(move);
        // 定跡にパスは無いので、見ていた局面の前後のパスの間だけを開く。
        if (passes && index >= ply) break;
        const applied = applyStudyMoveWithState(position, move);
        if (!applied.ok) break;
        position = applied.next;
        if (passes) {
            start = position;
            line = [];
            shown = 0;
            continue;
        }
        line.push(move);
        if (index < ply) shown++;
    }
    if (!isPlayable(start)) return null;
    const given = lineOf(start, line);
    return { line: given, names, cut: false, ply: given.startPly + shown };
}

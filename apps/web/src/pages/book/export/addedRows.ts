import type { AddedGroup, BookLine } from "@shogi/book-client";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { placeName, stepName } from "../added/names";

/** 選んだ手が後から足した同じ手に替わっていれば、残っている途中の手までに縮める。 */
const lineTo = (line: BookLine, ply: number): BookLine => ({
    ...line,
    moves: line.moves.slice(0, ply - line.startPly),
});

export interface AddedRow {
    key: string;
    at: string;
    move: string;
    value: number | null;
}

/** 新しい定跡に入る足した手を、手数の順に `count` 行まで。一緒に足した途中の手は出さない。 */
export function addedRows(
    groups: readonly AddedGroup[],
    notation: MoveDisplayNotation,
    count: number,
): AddedRow[] {
    return groups
        .flatMap(({ steps, line, used, status }) => {
            const inBook = steps
                .map((step, i) => ({ step, line, value: status?.[i]?.value ?? null }))
                .filter((_, i) => used[i]);
            // ファイルから読み込んだまとまりは、手どうしがつながっていない。
            return line ? inBook.slice(-1) : inBook;
        })
        .sort((a, b) => a.step.ply - b.step.ply)
        .slice(0, count)
        .map(({ step, line, value }) => ({
            key: `${step.sfen} ${step.usi}`,
            at: placeName(step, line && lineTo(line, step.ply), notation),
            move: stepName(step, notation),
            value,
        }));
}

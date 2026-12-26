import type { AddedGroup } from "@shogi/book-client";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { usedMoves } from "../added/entries";
import { placeName, stepName } from "../added/names";

export interface AddedRow {
    key: string;
    at: string;
    move: string;
    value: number | null;
}

/** 定跡に入る足した手を、手数の順に `count` 行まで。一緒に足した途中の手は出さない。 */
export function addedRows(
    groups: readonly AddedGroup[],
    notation: MoveDisplayNotation,
    count: number,
): AddedRow[] {
    const { isUsed, usedValue } = usedMoves(groups);
    return groups
        .flatMap(({ steps, line }) =>
            // ファイルから読み込んだまとまりは、手どうしがつながっていない。
            (line ? steps.slice(-1) : steps).filter(isUsed).map((step) => ({ step, line })),
        )
        .sort((a, b) => a.step.ply - b.step.ply)
        .slice(0, count)
        .map(({ step, line }) => ({
            key: `${step.sfen} ${step.usi}`,
            at: placeName(step, line, notation),
            move: stepName(step, notation),
            value: usedValue(step),
        }));
}

import { parseStudySfen } from "@shogi/app-core";
import type { AddedGroup, AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { walkLine } from "../positions";

export interface AddedRow {
    key: string;
    /** 足した局面。`24手目 ☖4二玉 の次`。 */
    at: string;
    move: string;
    value: number | null;
}

/** その局面へ進んだ手が分かれば、手も書く。 */
function placeOf(
    { ply }: AddedStep,
    line: AddedGroup["line"],
    notation: MoveDisplayNotation,
): string {
    const points = line ? walkLine(line) : [];
    const [before, reached] = points.slice(-2);
    if (!reached?.move) return t("bookPage.export.ply", { n: ply });
    const { position } = before;
    const move = withTurnMark(position.turn, formatBookMove(position, reached.move, notation));
    return t("bookPage.export.addedAfter", { n: ply, move });
}

function rowOf(step: AddedStep, line: AddedGroup["line"], notation: MoveDisplayNotation): AddedRow {
    const position = parseStudySfen(step.sfen);
    return {
        key: `${step.sfen} ${step.usi}`,
        at: placeOf(step, line, notation),
        move: withTurnMark(position.turn, formatBookMove(position, step.usi, notation)),
        value: step.value,
    };
}

/** 足した手の一覧の行。途中の手も一緒に足したまとまりは、選んだ手だけを出す。 */
export function addedRows(
    groups: readonly AddedGroup[],
    notation: MoveDisplayNotation,
): AddedRow[] {
    return groups
        .flatMap(({ steps, line }) =>
            // ファイルから読み込んだまとまりは、手どうしがつながっていない。
            (line ? steps.slice(-1) : steps).map((step) => ({ step, line })),
        )
        .sort((a, b) => a.step.ply - b.step.ply)
        .map(({ step, line }) => rowOf(step, line, notation));
}

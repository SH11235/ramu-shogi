import { parseStudySfen } from "@shogi/app-core";
import type { AddedStep, BookLine } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { walkLine } from "../positions";
import { moveNameAt } from "../viewer/values";

export function stepName({ sfen, usi }: AddedStep, notation: MoveDisplayNotation): string {
    const position = parseStudySfen(sfen);
    return withTurnMark(position.turn, formatBookMove(position, usi, notation));
}

/** 足した局面。その局面へ進んだ手が分かれば、手も書く。`24手目 ☖4二玉 の次`。 */
export function placeName(
    { ply }: AddedStep,
    line: BookLine | null,
    notation: MoveDisplayNotation,
): string {
    const points = line ? walkLine(line) : [];
    const move = points.length > 0 ? moveNameAt(points, points.length - 1, notation) : "";
    return move
        ? t("bookPage.export.addedAfter", { n: ply, move })
        : t("bookPage.export.ply", { n: ply });
}

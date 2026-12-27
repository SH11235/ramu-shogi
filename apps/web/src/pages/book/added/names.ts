import { parseStudySfen } from "@shogi/app-core";
import type { AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { walkLine } from "../positions";
import type { SampleOpening } from "../sample";
import { moveNameAt } from "../viewer/values";
import type { AddedMove, countAdditions } from "./entries";

/** `previous` は、その局面へ進んだ手。 */
export function stepName(
    { sfen, usi }: AddedStep,
    notation: MoveDisplayNotation,
    previous: string | null = null,
): string {
    const position = parseStudySfen(sfen);
    return withTurnMark(position.turn, formatBookMove(position, usi, notation, previous));
}

/** 足した手。表と棋譜の行と同じく、前の手の升へ動く手は「同歩」と書く。 */
export const moveName = ({ step, line }: AddedMove, notation: MoveDisplayNotation) =>
    stepName(step, notation, line?.moves.at(-1));

/**
 * 足した局面。`角換わり ☗1六歩 の次`。手順の分からない手は、手数だけで書く。
 */
export function placeName(
    { step, line }: AddedMove,
    opening: SampleOpening | undefined,
    notation: MoveDisplayNotation,
): string {
    const points = line ? walkLine(line) : [];
    const move = points.length > 0 ? moveNameAt(points, points.length - 1, notation) : "";
    const place = move
        ? t("bookPage.added.after", { move })
        : t("bookPage.added.place", { n: step.ply + 1 });
    return opening ? `${t(`bookPage.open.opening.${opening}`)} ${place}` : place;
}

/** `足した手 3`。値を替えただけなら `替えた値 1`、両方あれば並べて書く。 */
export function additionsTitle({ added, revised }: ReturnType<typeof countAdditions>): string {
    const parts = [
        added > 0 && t("bookPage.added.title", { n: added }),
        revised > 0 && t("bookPage.added.revised", { n: revised }),
    ].filter(Boolean);
    return parts.join(t("bookPage.added.and")) || t("bookPage.viewer.added");
}

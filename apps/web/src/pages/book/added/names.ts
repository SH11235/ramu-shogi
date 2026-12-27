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
import type { countAdditions, ListedMove } from "./entries";

/** `before` は、並べて書く 1 つ前の手。 */
export function stepName(
    { sfen, ply, usi }: AddedStep,
    notation: MoveDisplayNotation,
    before?: AddedStep,
): string {
    const position = parseStudySfen(sfen);
    const previous = before?.ply === ply - 1 ? before.usi : null;
    return withTurnMark(position.turn, formatBookMove(position, usi, notation, previous));
}

/**
 * 足した局面。`角換わり ☗1六歩 の次`。手順の分からない手は、手数だけで書く。
 */
export function placeName(
    { step, line }: ListedMove,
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

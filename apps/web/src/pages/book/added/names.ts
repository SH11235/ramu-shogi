import { parseStudySfen } from "@shogi/app-core";
import type { AddedStep, BookLine } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { walkLine } from "../positions";
import { SAMPLE_OPENINGS, type SampleOpening, sampleLine } from "../sample";
import { moveNameAt } from "../viewer/values";

export function stepName({ sfen, usi }: AddedStep, notation: MoveDisplayNotation): string {
    const position = parseStudySfen(sfen);
    return withTurnMark(position.turn, formatBookMove(position, usi, notation));
}

/** 手順が見本の戦型の手順の途中か続きで、1 つに決まれば、その戦型。 */
export function openingAlong({ start, moves }: BookLine): SampleOpening | undefined {
    const found = SAMPLE_OPENINGS.filter((opening) => {
        const line = sampleLine(opening);
        const shared = line.moves.slice(0, moves.length);
        return line.start === start && shared.every((move, i) => move === moves[i]);
    });
    return found.length === 1 ? found[0] : undefined;
}

/** 手の番号。`角換わり 13手目`。戦型の名前が分からなければ、手数だけ。 */
export const placeName = ({ ply }: AddedStep, opening: SampleOpening | undefined): string =>
    opening
        ? t("bookPage.added.placeIn", {
              name: t(`bookPage.open.opening.${opening}`),
              n: ply + 1,
          })
        : t("bookPage.added.place", { n: ply + 1 });

/** 手を足した局面へ進んだ手。`☖3二金の次`。分からなければ null。 */
export function afterName(line: BookLine | null, notation: MoveDisplayNotation): string | null {
    const points = line ? walkLine(line) : [];
    const move = points.length > 0 ? moveNameAt(points, points.length - 1, notation) : "";
    return move ? t("bookPage.added.after", { move }) : null;
}

/** 取り消すボタンの字。一緒に消える手があれば、その数も書く。 */
export const undoLabel = (count: number): string =>
    count > 1 ? t("bookPage.added.undoMany", { n: count }) : t("bookPage.added.undo");

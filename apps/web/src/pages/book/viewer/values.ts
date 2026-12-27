import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import type { LinePoint } from "../positions";
import type { LineOrigin } from "../view";

/** 向きの分かる評価値。 */
export const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** その局面へ進んだ手。開始局面は空。 */
export function moveNameAt(
    line: readonly LinePoint[],
    index: number,
    notation: MoveDisplayNotation,
): string {
    const { move } = line[index];
    if (move === null || index === 0) return "";
    const { position } = line[index - 1];
    return withTurnMark(position.turn, formatBookMove(position, move, notation));
}

/** 手順の始まりの局面。手の代わりに、どんな局面かを書く。 */
export function startName(from: LineOrigin): string {
    if (from === "similar") return t("bookPage.line.similar");
    if (from === "image") return t("bookPage.viewer.pictured");
    if (from === "placed") return t("bookPage.viewer.placed");
    if (from === "pasted") return t("bookPage.viewer.pasted");
    return t("bookPage.viewer.start");
}

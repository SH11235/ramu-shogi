import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import type { LinePoint } from "../positions";
import type { LineOrigin } from "../view";
import type { BookViewer } from "./context";

/** 向きの分かる評価値。 */
export const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** 盤を差し替える欄が出ているか。画像は履歴に残らないので、戻る・進むで `view` だけが画像になることがある。 */
export const editsBoard = ({ view, image }: Pick<BookViewer, "view" | "image">) =>
    view.panel === "place" || (view.panel === "image" && image !== null);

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

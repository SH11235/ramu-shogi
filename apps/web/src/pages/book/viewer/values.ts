import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import type { LinePoint } from "../positions";
import { type BookView, onKifu } from "../view";
import type { BookViewer, ViewerPosition } from "./context";

/** 向きの分かる評価値。 */
export const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** 盤を差し替える欄が出ているか。画像は履歴に残らないので、戻る・進むで `view` だけが画像になることがある。 */
export const editsBoard = ({ view, image }: Pick<BookViewer, "view" | "image">) =>
    view.panel === "place" || (view.panel === "image" && image !== null);

/** その局面の評価値。1 位の手の値で、候補手が無ければ、1 手前の候補手に載っている値。 */
export function valueAt(line: readonly ViewerPosition[], index: number): number | null {
    const { moves, move } = line[index];
    if (moves.length > 0) return moves[0].value;
    return line[index - 1]?.moves.find(({ usi }) => usi === move)?.value ?? null;
}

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

/** `line` のうち、渡した棋譜の終わりまで。棋譜から分かれた手順なら null。 */
export const gameLine = (view: BookView, line: readonly ViewerPosition[]) =>
    view.kifu && onKifu(view) ? line.slice(0, view.kifu.line.moves.length + 1) : null;

/** 1 つ前の局面の候補手に載っている手の手数。 */
export function bookPlies(line: readonly ViewerPosition[]): Set<number> {
    return new Set(
        line
            .filter((at, i) => line[i - 1]?.moves.some(({ usi }) => usi === at.move))
            .map(({ ply }) => ply),
    );
}

/** 頭から続けて候補手に載っていて、途中で外れるとき、載っている最後の手の手数。 */
export function lastBookPly(line: readonly ViewerPosition[]): number | null {
    const inBook = bookPlies(line);
    const outside = line.slice(1).find(({ ply }) => !inBook.has(ply));
    const last = outside && outside.ply - 1;
    return last !== undefined && inBook.size > 0 && last === Math.max(...inBook) ? last : null;
}

import {
    applyMoveWithState,
    type PositionState,
    parseStudySfen,
    positionToBookKey,
} from "@shogi/app-core";
import type { BookLine } from "@shogi/book-client";

export interface LinePoint {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
    /** 手数を含まない SFEN。 */
    sfen: string;
    position: PositionState;
}

/** `position` で `usi` を指した局面の、手数を含まない SFEN。 */
export const sfenAfter = (position: PositionState, usi: string) =>
    positionToBookKey(applyMoveWithState(position, usi).next);

/** 手順の各局面。指せない手があれば、その手前まで。 */
export function walkLine({ start, startPly, moves }: BookLine): LinePoint[] {
    let position = parseStudySfen(start);
    const points: LinePoint[] = [
        { ply: startPly, move: null, sfen: positionToBookKey(position), position },
    ];
    for (const move of moves) {
        const { ok, next } = applyMoveWithState(position, move);
        if (!ok) break;
        position = next;
        const ply = startPly + points.length;
        points.push({ ply, move, sfen: positionToBookKey(position), position });
    }
    return points;
}

const swapCase = (text: string) =>
    text.replace(/[a-z]/gi, (letter) =>
        letter === letter.toUpperCase() ? letter.toLowerCase() : letter.toUpperCase(),
    );

const RANKS = "abcdefghi";
const turnSquares = (usi: string) =>
    usi.replace(
        /(\d)([a-i])/g,
        (_, file: string, rank: string) => `${10 - Number(file)}${RANKS[8 - RANKS.indexOf(rank)]}`,
    );

/**
 * 後手番なら盤を 180 度回して先後を入れ替え、先手番の局面の手にそろえたもの。定跡は、回すと同じになる手を
 * 1 つの手として扱う。`sfen` は、手数を含まない SFEN。
 */
export function asSenteMove({ sfen, usi }: { sfen: string; usi: string }) {
    const [board, turn, hands] = sfen.split(" ");
    if (turn !== "w") return { sfen, usi };
    const turned = swapCase((board.match(/\+?[^+]/g) ?? []).reverse().join(""));
    // 持ち駒は、先手の分から書く。
    const held = swapCase(hands).match(/\d*[a-z]/gi) ?? [];
    const isSente = (piece: string) => piece === piece.toUpperCase();
    const sorted = [...held.filter(isSente), ...held.filter((piece) => !isSente(piece))].join("");
    return { sfen: `${turned} b ${sorted || "-"}`, usi: turnSquares(usi) };
}

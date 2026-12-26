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

import { isLegalMove, type PositionState, parseStudySfen } from "@shogi/app-core";
import {
    convertPvToDisplay,
    formatRecordMove,
    type MoveDisplayNotation,
    pvMoveText,
} from "@shogi/ui/notation/moveDisplay";

/** 1 手目の前で、局面がまだ届いていないときの局面。 */
export const STARTPOS_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const readPosition = (sfen: string): PositionState | null => {
    try {
        return parseStudySfen(sfen);
    } catch {
        return null;
    }
};

/** 指した手 (USI) を、棋譜の表記にする。直前の局面を読めないときは「?」。 */
export function csaMoveText(
    usi: string,
    sfenBefore: string | undefined,
    notation: MoveDisplayNotation,
): string {
    const position = sfenBefore === undefined ? null : readPosition(sfenBefore);
    return position ? formatRecordMove(notation, usi, position.turn, position.board) : "?";
}

/**
 * 読み筋を、棋譜の表記にする。先読みの読み筋は今の盤より先の局面から始まるので、最初の手を
 * `sfen` の局面で指せないときは空文字を返す (盤と合わない手を並べない)。
 */
export function csaPvText(
    pv: string[],
    sfen: string | null,
    notation: MoveDisplayNotation,
): string {
    const position = readPosition(sfen ?? STARTPOS_SFEN);
    if (!position || pv.length === 0 || !isLegalMove(position, pv[0])) return "";
    return convertPvToDisplay(pv, position, notation)
        .map((move) => pvMoveText(move.displayText))
        .join(" ");
}

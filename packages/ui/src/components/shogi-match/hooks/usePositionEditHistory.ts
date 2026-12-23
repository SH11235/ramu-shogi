import { getAllSquares, type PositionState } from "@shogi/app-core";
import { useState } from "react";
import { PIECE_BOX_ORDER } from "../utils/pieceBox";

/** さかのぼれる手数の上限 */
const HISTORY_LIMIT = 200;

/** 盤・持ち駒・手番が同じか。棋譜の作り直しなどで、中身が同じまま別の値になることがある */
function isSameSetup(a: PositionState, b: PositionState): boolean {
    return (
        a.turn === b.turn &&
        getAllSquares().every((square) => {
            const [x, y] = [a.board[square], b.board[square]];
            return x?.type === y?.type && x?.owner === y?.owner && !x?.promoted === !y?.promoted;
        }) &&
        (["sente", "gote"] as const).every((owner) =>
            PIECE_BOX_ORDER.every(
                (piece) => (a.hands[owner][piece] ?? 0) === (b.hands[owner][piece] ?? 0),
            ),
        )
    );
}

/**
 * 開始局面の編集を 1 つずつ元に戻す。盤・駒台・手番のどの操作で変わっても控えられるよう、編集中の局面の
 * 変化を見る。編集を閉じると控えを捨てる。戻す編集が無ければ null を返す。
 */
export function usePositionEditHistory({
    editing,
    position,
    applyEditedPosition,
}: {
    editing: boolean;
    position: PositionState;
    applyEditedPosition: (next: PositionState) => unknown;
}): (() => void) | null {
    const [history, setHistory] = useState<{
        current: PositionState;
        past: readonly PositionState[];
    } | null>(null);
    if (!editing) {
        if (history) setHistory(null);
    } else if (!history) {
        setHistory({ current: position, past: [] });
    } else if (history.current !== position) {
        // 局面を変換できなかった編集は、控えにある局面そのものへ戻される。その編集は数えない。
        const rolledBackTo = history.past.lastIndexOf(position);
        setHistory({
            current: position,
            past:
                rolledBackTo >= 0
                    ? history.past.slice(0, rolledBackTo)
                    : isSameSetup(history.current, position)
                      ? history.past
                      : [...history.past, history.current].slice(-HISTORY_LIMIT),
        });
    }

    const previous = editing ? history?.past.at(-1) : undefined;
    if (!history || !previous) return null;
    return () => {
        setHistory({ current: previous, past: history.past.slice(0, -1) });
        applyEditedPosition(previous);
    };
}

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
    // 戻した先の編集も残しておく。変換に失敗して局面が戻されたとき、控えのその場所へ戻れるようにする。
    const [history, setHistory] = useState<{
        states: readonly PositionState[];
        index: number;
    } | null>(null);
    if (!editing) {
        if (history) setHistory(null);
    } else if (!history) {
        setHistory({ states: [position], index: 0 });
    } else if (history.states[history.index] !== position) {
        const { states, index } = history;
        const known = states.lastIndexOf(position);
        if (known >= 0) {
            setHistory({ states, index: known });
        } else if (isSameSetup(states[index], position)) {
            setHistory({
                states: states.map((state, i) => (i === index ? position : state)),
                index,
            });
        } else {
            const next = [...states.slice(0, index + 1), position].slice(-HISTORY_LIMIT);
            setHistory({ states: next, index: next.length - 1 });
        }
    }

    if (!editing || !history || history.index === 0) return null;
    return () => {
        const index = history.index - 1;
        setHistory({ states: history.states, index });
        applyEditedPosition(history.states[index]);
    };
}

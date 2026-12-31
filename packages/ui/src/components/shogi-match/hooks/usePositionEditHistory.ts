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

export interface PositionEditHistory {
    /** 編集を 1 つ元に戻す。戻す編集が無ければ null */
    undo: (() => void) | null;
    /** 編集を始めたときの局面。編集していないときと、そこから何も変わっていないときは null */
    original: PositionState | null;
}

/**
 * 開始局面の編集の控え。盤・駒台・手番のどの操作で変わっても控えられるよう、編集中の局面の変化を見る。
 * 編集を閉じると控えを捨てる。
 */
export function usePositionEditHistory({
    editing,
    position,
    applyEditedPosition,
}: {
    editing: boolean;
    position: PositionState;
    applyEditedPosition: (next: PositionState) => unknown;
}): PositionEditHistory {
    // 戻した先の編集も残しておく。変換に失敗して局面が戻されたとき、控えのその場所へ戻れるようにする。
    // `original` は、さかのぼれる手数を超えて編集しても捨てない。
    const [history, setHistory] = useState<{
        original: PositionState;
        states: readonly PositionState[];
        index: number;
    } | null>(null);
    if (!editing) {
        if (history) setHistory(null);
    } else if (!history) {
        setHistory({ original: position, states: [position], index: 0 });
    } else if (history.states[history.index] !== position) {
        const { original, states, index } = history;
        const known = states.lastIndexOf(position);
        if (known >= 0) {
            setHistory({ original, states, index: known });
        } else if (isSameSetup(states[index], position)) {
            setHistory({
                original,
                states: states.map((state, i) => (i === index ? position : state)),
                index,
            });
        } else {
            const next = [...states.slice(0, index + 1), position].slice(-HISTORY_LIMIT);
            setHistory({ original, states: next, index: next.length - 1 });
        }
    }

    if (!editing || !history) return { undo: null, original: null };
    const { original, states, index } = history;
    return {
        undo:
            index === 0
                ? null
                : () => {
                      setHistory({ original, states, index: index - 1 });
                      applyEditedPosition(states[index - 1]);
                  },
        original: isSameSetup(original, position) ? null : original,
    };
}

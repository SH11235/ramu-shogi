import { createInitialPositionState, type PositionState, type Square } from "@shogi/app-core";
import type { AdditionsState, PlacedResult } from "@shogi/book-client";
import { pieceCode, squares } from "../image/reading";

/** 升ごとの SFEN の駒。何も置いていない升は `""`。 */
export type Placement = readonly string[];

export const EMPTY_PLACEMENT: Placement = squares.map(() => "");

/** 並べている盤と、その盤から見つかった局面。 */
export interface Placing {
    /** 並べてきた盤。最後がいまの盤。 */
    boards: readonly Placement[];
    /** 最後に探し終えた結果。`result` が null なら、探せなかった。 */
    found: { board: string; additions: AdditionsState; result: PlacedResult | null } | null;
    /** 見つかった局面を、上からどこまで送って見ていたか。 */
    scroll: number;
    /** スマホで、見つかった局面の一覧を出しているか。 */
    listed: boolean;
}

export const NOT_PLACED: Placing = { boards: [], found: null, scroll: 0, listed: false };

export function placementOf({ board }: Pick<PositionState, "board">): Placement {
    return squares.map((square) => {
        const piece = board[square];
        return piece ? pieceCode(piece.owner, piece.type, piece.promoted) : "";
    });
}

export const HIRATE_PLACEMENT = placementOf(createInitialPositionState());

/** 升の駒を `piece` にする。`from` があれば、その升から動かす。`""` なら消す。 */
export function put(placement: Placement, square: Square, piece: string, from?: Square): Placement {
    const to = squares.indexOf(square);
    // 玉は 1 枚ずつなので、置き直しは移動になる。
    const old =
        piece.toUpperCase() === "K" ? placement.indexOf(piece) : from ? squares.indexOf(from) : -1;
    if (placement[to] === piece && (old < 0 || old === to)) return placement;
    return placement.map((code, i) => (i === to ? piece : i === old ? "" : code));
}

/** 成りを除いた駒の字。 */
export const typeOf = (code: string) => code.slice(-1);

export const canPromote = (code: string) => !"KkGg".includes(typeOf(code));

export const promote = (code: string) => (code.startsWith("+") ? typeOf(code) : `+${code}`);

/** 先手の駒は後手の駒に、後手の駒は先手の駒にする。 */
export const changeSide = (code: string) =>
    code === code.toUpperCase() ? code.toLowerCase() : code.toUpperCase();

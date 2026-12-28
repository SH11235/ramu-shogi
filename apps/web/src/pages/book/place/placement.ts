import { createInitialPositionState, type PositionState, type Square } from "@shogi/app-core";
import type { AdditionsState, PlacedResult } from "@shogi/book-client";
import { pieceCode, squares } from "../image/reading";

/** 升ごとの SFEN の駒。何も置いていない升は `""`。 */
export type Placement = readonly string[];

export const EMPTY_PLACEMENT: Placement = squares.map(() => "");

/** 次に押した升に働くもの。駒箱の駒か、盤で選んだ駒。 */
export type Held = { piece: string } | { square: Square } | null;

/** 並べている盤と、その盤から見つかった局面。 */
export interface Placing {
    /** 最後に欄を開いたときに見ていた局面から始めた盤。 */
    seen: Placement;
    /** 並べ始めの盤。 */
    first: Placement;
    /** その後に並べてきた盤。最後がいまの盤。 */
    boards: readonly Placement[];
    held: Held;
    /** 最後に探し終えた結果。`result` が null なら、探せなかった。 */
    found: { board: string; additions: AdditionsState; result: PlacedResult | null } | null;
    /** 見つかった局面を、上からどこまで送って見ていたか。 */
    scroll: number;
    /** スマホで、見つかった局面の一覧を出しているか。 */
    listed: boolean;
}

export const NOT_PLACED: Placing = {
    seen: EMPTY_PLACEMENT,
    first: EMPTY_PLACEMENT,
    boards: [],
    held: null,
    found: null,
    scroll: 0,
    listed: false,
};

export function placementOf({ board }: Pick<PositionState, "board">): Placement {
    return squares.map((square) => {
        const piece = board[square];
        return piece ? pieceCode(piece.owner, piece.type, piece.promoted) : "";
    });
}

export const HIRATE_PLACEMENT = placementOf(createInitialPositionState());

const isSame = (a: Placement, b: Placement) => a.every((piece, i) => piece === b[i]);

export const boardOf = ({ first, boards }: Placing): Placement => boards.at(-1) ?? first;

/** 並べてきた盤を `boards` に替える。前の盤で見つけた局面の一覧は閉じる。 */
export const withBoards = (placing: Placing, boards: Placing["boards"]): Placing => ({
    ...placing,
    boards,
    listed: false,
});

/** 盤を `next` に替える。「元に戻す」で、替える前に戻せる。 */
export const withBoard = (placing: Placing, next: Placement): Placing =>
    isSame(boardOf(placing), next) ? placing : withBoards(placing, [...placing.boards, next]);

/**
 * `position` を見ていて、並べる欄を開いた。見ていた駒から始める。並べかけの盤は「元に戻す」で戻せ、
 * 前と同じ局面から開いたなら、その続きから始める。
 */
export function startPlacing(placing: Placing, position: Pick<PositionState, "board">): Placing {
    const shown = placementOf(position);
    // 初めの形からは、並べ直すところが無い。
    const seen = isSame(shown, HIRATE_PLACEMENT) ? EMPTY_PLACEMENT : shown;
    if (isSame(placing.seen, seen)) return { ...placing, held: null };
    const opened = { ...placing, seen, held: null, scroll: 0, listed: false };
    return placing.boards.length > 0 ? withBoard(opened, seen) : { ...opened, first: seen };
}

/** 見つかった局面を開いたときの盤 `source` へ戻る。その後に並べた盤は「元に戻す」で戻せる。 */
export const returnTo = (placing: Placing, source: Placing): Placing => ({
    ...source,
    first: placing.first,
    boards: withBoard(placing, boardOf(source)).boards,
    held: null,
});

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

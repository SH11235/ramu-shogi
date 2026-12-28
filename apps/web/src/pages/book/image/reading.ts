import {
    getAllSquares,
    type PieceType,
    type Player,
    type PositionState,
    parseStudySfen,
    positionToBookKey,
    type Square,
} from "@shogi/app-core";
import {
    type BoardCorners,
    type BoardReading,
    type BoardReadResult,
    missingPieces,
    rotate,
    type SquareReading,
    toSfen,
    validateBoard,
} from "@shogi/board-reader";
import type { BookLine } from "@shogi/book-client";
import { isPlayable } from "../give/record";

export const squares = getAllSquares();
export const handTypes = ["R", "B", "G", "S", "N", "L", "P"] as const;
export const sides = ["sente", "gote"] as const;
export type Settings = Pick<PositionState, "turn" | "hands">;

interface DraftCell extends SquareReading {
    /** 画像から読み取った駒。直した後も残す。 */
    read: string;
}

export interface Draft {
    cells: DraftCell[];
    /** 見直す升。直した升も残し、並びも変えない。 */
    rows: number[];
    reversed: boolean;
    /** 画像に写らないので、利用者が入れた手番と持ち駒。 */
    manual: Partial<Settings>;
}

/** 読み取りに自信の無い升だけを、利用者が選んだときにサーバーへ送って読み直せるか。ビルドの設定が無い限り送らない。 */
export const canReview = () => import.meta.env.VITE_BOARD_REVIEW === "true";

/** 渡された画像と、読み取って直した分。 */
export interface ImageReview {
    file: File;
    /** 利用者が合わせた四隅。 */
    corners?: BoardCorners;
    /** 最後に読めた結果と、それを直した盤。 */
    scan?: { draft: Draft; reading: BoardReading };
    failure?: Extract<BoardReadResult, { ok: false }>["reason"] | "outdated";
    /** まだ読み終えていない。途中で欄を閉じたら、次に開いたときに読む。 */
    unread: boolean;
}

/** SFEN の駒の文字。 */
export const pieceCode = (owner: Player, type: PieceType, promoted = false) =>
    (promoted ? "+" : "") + (owner === "sente" ? type : type.toLowerCase());

export function readDraft(cells: BoardReading["squares"]): Draft {
    return {
        cells: cells.map((cell) => ({ ...cell, read: cell.piece })),
        rows: cells.flatMap((cell, i) => (cell.doubtful ? [i] : [])),
        reversed: false,
        manual: {},
    };
}

/** 盤で押した升を、見直す升に加える。 */
export function inspect(draft: Draft, square: Square): Draft {
    const index = squares.indexOf(square);
    return draft.rows.includes(index) ? draft : { ...draft, rows: [index, ...draft.rows] };
}

export function correct(draft: Draft, index: number, piece: string): Draft {
    return {
        ...draft,
        cells: draft.cells.map((cell, i) =>
            i === index ? { ...cell, piece, doubtful: false } : cell,
        ),
    };
}

/** 読み取りに自信が無く、まだ利用者が選んでいない升。 */
export const unsettled = ({ cells }: Draft) =>
    cells.flatMap(({ doubtful }, i) => (doubtful ? [i] : []));

export function reverseDraft(draft: Draft): Draft {
    const pieces = rotate(draft.cells.map(({ piece }) => piece));
    const read = rotate(draft.cells.map((cell) => cell.read));
    return {
        ...draft,
        reversed: !draft.reversed,
        rows: draft.rows.map((i) => 80 - i),
        cells: [...draft.cells].reverse().map((cell, i) => ({
            ...cell,
            piece: pieces[i],
            read: read[i],
            choices: rotate(cell.choices).reverse(),
        })),
    };
}

export const boardPart = ({ cells }: Draft) => toSfen(cells.map(({ piece }) => piece));

/** 盤に、利用者が入れた手番と持ち駒を合わせた局面。 */
export function positionOf(draft: Draft): PositionState {
    return { ...parseStudySfen(`${boardPart(draft)} b -`), ...draft.manual };
}

export function assess(draft: Draft, position: PositionState) {
    const pieces = draft.cells.map((c) => c.piece);
    const issues = validateBoard(pieces);
    const remaining = missingPieces(pieces);
    const extra: PieceType[] = [];
    for (const type of handTypes) {
        for (const side of sides) remaining[type] -= position.hands[side][type] ?? 0;
        if (remaining[type] < 0 || issues.some((i) => i.kind === "tooMany" && i.piece === type))
            extra.push(type);
    }
    const king =
        issues.find((i) => i.kind === "duplicateKing") ??
        issues.find((i) => i.kind === "missingKing");
    const misplaced = king ?? issues.find((i) => i.kind === "deadPiece" || i.kind === "doublePawn");
    // 玉と駒の数が合っていて指せないのは、手番でない側の玉に王手が掛かっているとき。
    const checked = !misplaced && extra.length === 0 && !isPlayable(position);
    const waiting = position.turn === "sente" ? "k" : "K";
    const problem = checked
        ? { kind: "inCheck" as const, squares: [pieces.indexOf(waiting)] }
        : misplaced;
    const line: BookLine | null =
        problem || extra.length
            ? null
            : {
                  start: positionToBookKey(position),
                  startPly: position.turn === "sente" ? 0 : 1,
                  moves: [],
              };
    return { remaining, extra, problem, line };
}

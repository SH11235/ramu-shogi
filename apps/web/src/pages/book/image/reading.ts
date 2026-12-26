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
export interface Draft {
    cells: SquareReading[];
    queue: number[];
    reversed: boolean;
    manual: Partial<Settings>;
}

/** 確かめる画像と、読み取って直した分。 */
export interface ImageReview {
    file: File;
    /** 利用者が合わせた四隅。 */
    corners?: BoardCorners;
    /** 最後に読めた結果と、それを直した盤。 */
    scan?: { draft: Draft; reading: BoardReading; total: number };
    failure?: Extract<BoardReadResult, { ok: false }>["reason"] | "outdated";
    /** まだ読み終えていない。途中で欄を閉じたら、次に開いたときに読む。 */
    unread: boolean;
}

/** SFEN の駒の文字。 */
export const pieceCode = (owner: Player, type: PieceType, promoted = false) =>
    (promoted ? "+" : "") + (owner === "sente" ? type : type.toLowerCase());

export function readDraft(cells: BoardReading["squares"]): Draft {
    return {
        cells,
        queue: cells.flatMap((s, i) => (s.doubtful ? [i] : [])),
        reversed: false,
        manual: {},
    };
}

export function draftFrom(position?: PositionState): Draft {
    const draft = readDraft(
        squares.map((square) => {
            const p = position?.board[square];
            return {
                piece: p ? pieceCode(p.owner, p.type, p.promoted) : "",
                choices: [],
                doubtful: false,
            };
        }),
    );
    if (position) draft.manual = { turn: position.turn, hands: position.hands };
    return draft;
}

export function inspect(draft: Draft, square: Square): Draft {
    const index = squares.indexOf(square);
    return { ...draft, queue: [index, ...draft.queue.filter((i) => i !== index)] };
}

export function correct(draft: Draft, index: number, piece: string): Draft {
    return {
        ...draft,
        cells: draft.cells.map((cell, i) =>
            i === index ? { ...cell, piece, doubtful: false } : cell,
        ),
        queue: draft.queue.filter((i) => i !== index),
    };
}

export function reverseDraft(draft: Draft): Draft {
    const pieces = rotate(draft.cells.map((c) => c.piece));
    return {
        ...draft,
        reversed: !draft.reversed,
        queue: draft.queue.map((i) => 80 - i),
        cells: draft.cells
            .slice()
            .reverse()
            .map((c, i) => ({ ...c, piece: pieces[i], choices: rotate(c.choices).reverse() })),
    };
}

export function boardPart(draft: Draft) {
    return toSfen(draft.cells.map((c) => c.piece));
}

export function matchesFor(board: string, results: string[]) {
    return [...new Set(results)]
        .filter((s) => s.startsWith(`${board} `))
        .map((s) => parseStudySfen(s));
}

export function resolvePosition(draft: Draft, matches: PositionState[]) {
    const board = boardPart(draft);
    const base = parseStudySfen(`${board} b -`);
    const choices = draft.manual.turn
        ? matches.filter((m) => m.turn === draft.manual.turn)
        : matches;
    const diff = handDifferences(choices);
    const common = choices[0];
    return {
        ...base,
        turn: draft.manual.turn ?? (diff.turn ? base.turn : (common?.turn ?? base.turn)),
        hands:
            draft.manual.hands ?? (diff.hands.length ? base.hands : (common?.hands ?? base.hands)),
    };
}

export function handDifferences(matches: PositionState[]) {
    const first = matches[0];
    return {
        turn: matches.some((m) => m.turn !== first.turn),
        hands: sides.flatMap((side) =>
            handTypes
                .filter((type) =>
                    matches.some(
                        (m) => (m.hands[side][type] ?? 0) !== (first.hands[side][type] ?? 0),
                    ),
                )
                .map((type) => ({ side, type })),
        ),
    };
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

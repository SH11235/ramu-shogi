import {
    type Hands,
    isKingInCheck,
    listLegalMoves,
    type PieceType,
    type Player,
    type PositionState,
} from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { PIECE_CAP, PIECE_LABELS } from "./constants";

/**
 * 持ち駒の状態をクローンする
 *
 * @param hands - クローン対象の持ち駒
 * @returns クローンされた持ち駒
 */
export function cloneHandsState(hands: Hands): Hands {
    return {
        sente: { ...hands.sente },
        gote: { ...hands.gote },
    };
}

/**
 * 持ち駒に駒を追加する（イミュータブル）
 *
 * @param hands - 元の持ち駒
 * @param owner - 駒の所有者
 * @param pieceType - 追加する駒の種類
 * @returns 新しい持ち駒の状態
 *
 * @example
 * ```typescript
 * const hands = { sente: { P: 1 }, gote: {} };
 * const newHands = addToHand(hands, "sente", "P");
 * // => { sente: { P: 2 }, gote: {} }
 * ```
 */
export function addToHand(hands: Hands, owner: Player, pieceType: PieceType): Hands {
    const next = cloneHandsState(hands);
    const current = next[owner][pieceType] ?? 0;
    next[owner][pieceType] = current + 1;
    return next;
}

/**
 * 持ち駒から駒を消費する（イミュータブル）
 *
 * @param hands - 元の持ち駒
 * @param owner - 駒の所有者
 * @param pieceType - 消費する駒の種類
 * @returns 新しい持ち駒の状態。駒が不足している場合は null
 *
 * @example
 * ```typescript
 * const hands = { sente: { P: 2 }, gote: {} };
 * const newHands = consumeFromHand(hands, "sente", "P");
 * // => { sente: { P: 1 }, gote: {} }
 *
 * const emptyHands = consumeFromHand(hands, "sente", "R");
 * // => null (駒が不足)
 * ```
 */
export function consumeFromHand(hands: Hands, owner: Player, pieceType: PieceType): Hands | null {
    const next = cloneHandsState(hands);
    const current = next[owner][pieceType] ?? 0;
    if (current <= 0) return null;
    if (current === 1) {
        delete next[owner][pieceType];
    } else {
        next[owner][pieceType] = current - 1;
    }
    return next;
}

/**
 * 局面内の全駒数をカウントする（盤上＋持ち駒）
 *
 * @param position - カウント対象の局面
 * @returns 各プレイヤーごとの駒種類別カウント
 *
 * @example
 * ```typescript
 * const position = { board: {...}, hands: {...}, turn: "sente", ply: 1 };
 * const counts = countPieces(position);
 * // => { sente: { K: 1, R: 1, ... }, gote: { K: 1, R: 1, ... } }
 * ```
 */
export function countPieces(position: PositionState): Record<Player, Record<PieceType, number>> {
    const counts: Record<Player, Record<PieceType, number>> = {
        sente: { K: 0, R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 },
        gote: { K: 0, R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 },
    };

    // 盤上の駒をカウント
    for (const piece of Object.values(position.board)) {
        if (!piece) continue;
        counts[piece.owner][piece.type] += 1;
    }

    // 持ち駒をカウント
    for (const owner of ["sente", "gote"] as Player[]) {
        const hand = position.hands[owner];
        for (const key of Object.keys(hand) as PieceType[]) {
            counts[owner][key] += hand[key] ?? 0;
        }
    }

    return counts;
}

const INVENTORY_ORDER: PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];

const OWNER_LABELS: Record<Player, SimpleMessageId> = {
    sente: "common.senteLabel",
    gote: "common.goteLabel",
};

/**
 * 局面内の駒数を、先手・後手を合算して数える（盤上＋双方の持ち駒）
 *
 * 駒の枚数の上限（歩 18・香桂銀金 4・角飛 2）は一組の駒についてのものなので、
 * 持ち主ごとではなく、この合計で比べる。
 */
export function countTotalPieces(position: PositionState): Record<PieceType, number> {
    const counts = countPieces(position);
    const total: Record<PieceType, number> = { K: 0, R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
    for (const key of Object.keys(total) as PieceType[]) {
        total[key] = counts.sente[key] + counts.gote[key];
    }
    return total;
}

/**
 * 駒の枚数が上限を超えるときのメッセージ
 */
export function pieceCapMessage(pieceType: PieceType): string {
    return t("match.positionEditor.totalPieceLimitError", {
        piece: PIECE_LABELS[pieceType],
        count: PIECE_CAP[pieceType],
    });
}

/**
 * 編集した局面が、局面として成り立つかを確かめる
 *
 * エンジン側（rshogi の `Position::from_board_state_json`）が受け付ける条件と揃えてある。
 * ここを通らない局面は SFEN に変換できないので、盤へ反映する前に弾く。
 *
 * - 玉は先手・後手それぞれ盤上に 1 枚まで（持ち駒にはできない）。詰将棋の攻め方のように、
 *   玉の無い側があってもよい（取り込んだ局面。対局は始められない。`matchStartProblem` を参照）
 * - それ以外の駒は、先手・後手の盤上と持ち駒を合わせて一組の枚数まで
 *
 * @returns 成り立つなら null、成り立たないなら理由のメッセージ
 */
export function validateEditedPosition(position: PositionState): string | null {
    for (const owner of ["sente", "gote"] as Player[]) {
        if ((position.hands[owner].K ?? 0) > 0) {
            return t("match.pieceDrop.kingInHandError");
        }
    }
    if (Object.values(kingsOnBoard(position)).some((count) => count > PIECE_CAP.K)) {
        return t("match.positionEditor.kingCountError");
    }

    const total = countTotalPieces(position);
    for (const pieceType of INVENTORY_ORDER) {
        if (total[pieceType] > PIECE_CAP[pieceType]) {
            return pieceCapMessage(pieceType);
        }
    }
    return null;
}

function kingsOnBoard(position: PositionState): Record<Player, number> {
    const kings: Record<Player, number> = { sente: 0, gote: 0 };
    for (const piece of Object.values(position.board)) {
        if (piece?.type === "K") kings[piece.owner] += 1;
    }
    return kings;
}

/** 玉の無い側（先手・後手の順）。玉を取る手は無いので、手順の途中でも開始局面と同じ。 */
export function sidesWithoutKing(position: PositionState): Player[] {
    const kings = kingsOnBoard(position);
    return (["sente", "gote"] as Player[]).filter((owner) => kings[owner] === 0);
}

/** 対局を始められない開始局面の理由と、その局面を研究ノートなら調べられるか。 */
export interface MatchStartProblem {
    text: string;
    studyable: boolean;
}

/** 歩が 2 枚以上ある筋を持つ側か（と金は数えない）。 */
function hasDoublePawn(position: PositionState, owner: Player): boolean {
    const files = new Set<string>();
    return Object.entries(position.board).some(([square, piece]) => {
        if (piece?.type !== "P" || piece.promoted || piece.owner !== owner) return false;
        if (files.has(square[0])) return true;
        files.add(square[0]);
        return false;
    });
}

/** 二度と動けない駒（1 段目の歩・香、1〜2 段目の桂。後手は逆の端）を持つ側か。 */
function hasStuckPiece(position: PositionState, owner: Player): boolean {
    const [last, second] = owner === "sente" ? ["a", "b"] : ["i", "h"];
    return Object.entries(position.board).some(([square, piece]) => {
        if (!piece || piece.promoted || piece.owner !== owner) return false;
        const rank = square[1];
        if (piece.type === "N") return rank === last || rank === second;
        return (piece.type === "P" || piece.type === "L") && rank === last;
    });
}

/**
 * 対局を始められない局面なら、その理由（無ければ null）。研究ノートで調べられるかは、
 * 研究ノートの開始局面の基準（`studyStartPositionError`）に合わせる。
 */
export function matchStartProblem(position: PositionState): MatchStartProblem | null {
    const missing = sidesWithoutKing(position);
    if (missing.length === 2) {
        return { text: t("match.positionEditor.noKingsError"), studyable: false };
    }
    const opponent = position.turn === "sente" ? "gote" : "sente";
    if (isKingInCheck({ ...position, turn: opponent })) {
        // 手番の側も王手なら、先に指す人を替えても直らない。
        const text = isKingInCheck(position)
            ? t("match.positionEditor.bothKingsInCheckError")
            : t("match.positionEditor.sideInCheckError", { side: t(OWNER_LABELS[opponent]) });
        return { text, studyable: false };
    }
    const invalid = validateEditedPosition(position);
    if (invalid) return { text: invalid, studyable: false };
    const studyable = (text: string): MatchStartProblem => ({ text, studyable: true });
    if (missing.length === 1) {
        const side = t(OWNER_LABELS[missing[0]]);
        return studyable(t("match.positionEditor.kingMissingError", { side }));
    }
    for (const owner of ["sente", "gote"] as const) {
        const side = t(OWNER_LABELS[owner]);
        if (hasDoublePawn(position, owner)) {
            return studyable(t("match.positionEditor.doublePawnError", { side }));
        }
        if (hasStuckPiece(position, owner)) {
            return studyable(t("match.positionEditor.unmovablePieceError", { side }));
        }
    }
    // 詰んでいる局面は、始めた瞬間に手番の側の負けで終わる。王手でなければ、パス権で指し継げることがある。
    if (isKingInCheck(position) && listLegalMoves(position).length === 0) {
        const side = t(OWNER_LABELS[position.turn]);
        return studyable(t("match.positionEditor.noLegalMovesError", { side }));
    }
    return null;
}

/** 研究ノートの開始局面にできない理由（無ければ null）。対局だけができない局面は、ノートにできる。 */
export function studyPositionProblem(position: PositionState): string | null {
    const problem = matchStartProblem(position);
    if (!problem || problem.studyable) return null;
    if (sidesWithoutKing(position).length === 2) return t("match.studyPosition.noKingsError");
    const waiting = position.turn === "sente" ? "gote" : "sente";
    if (isKingInCheck({ ...position, turn: waiting }) && !isKingInCheck(position)) {
        return t("match.studyPosition.sideInCheckError", { side: t(OWNER_LABELS[waiting]) });
    }
    return problem.text;
}

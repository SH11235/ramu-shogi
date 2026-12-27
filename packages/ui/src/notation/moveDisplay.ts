import type { BoardState, Piece, PieceType, Player, PositionState, Square } from "@shogi/app-core";
import {
    applyMoveAllowingStudyPass,
    canPromoteOnMove,
    dropNeedsMarker,
    formatWesternMove,
    relativeMoveNotation,
} from "@shogi/app-core";

/** 棋譜欄・読み筋の表示だけを扱う。KIFファイルの読み書きとは別に使う。 */
export type MoveDisplayNotation = "japanese" | "western";

// ============================================================
// 漢数字テーブル
// ============================================================

/** 筋（ファイル）の漢数字：1〜9 */
const FILE_KANJI: readonly string[] = ["", "１", "２", "３", "４", "５", "６", "７", "８", "９"];

/** 段（ランク）の漢数字：1〜9 (a=1, b=2, ..., i=9) */
const RANK_KANJI: readonly string[] = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

/** 同一マスへの移動を表す表記（全角スペースを含む） */
export const SAME_SQUARE_TEXT = "同　";

// ============================================================
// 駒名テーブル
// ============================================================

/** 駒種 → 日本語名（通常） */
export const PIECE_NAMES: Readonly<Record<PieceType, string>> = {
    P: "歩",
    L: "香",
    N: "桂",
    S: "銀",
    G: "金",
    B: "角",
    R: "飛",
    K: "玉",
};

/** 駒種 → 日本語名（成り駒） */
const PROMOTED_NAMES: Readonly<Record<PieceType, string>> = {
    P: "と",
    L: "成香",
    N: "成桂",
    S: "成銀",
    G: "金", // 金は成れないがフォールバック用
    B: "馬",
    R: "龍",
    K: "玉", // 玉は成れないがフォールバック用
};

// ============================================================
// 変換関数
// ============================================================

/**
 * USI形式のマス座標をKIF形式（漢数字）に変換
 * @param sq "5e" のようなUSI形式マス座標
 * @returns "５五" のような漢数字表記
 */
export function squareToKanji(sq: string): string {
    const file = parseInt(sq[0], 10); // 1-9
    const rankChar = sq[1]; // 'a'-'i'
    const rank = rankChar.charCodeAt(0) - 96; // a=1, b=2, ..., i=9

    if (file < 1 || file > 9 || rank < 1 || rank > 9) {
        return sq; // フォールバック
    }

    return `${FILE_KANJI[file]}${RANK_KANJI[rank]}`;
}

/** 棋譜欄の表示だけを切り替える。ファイル形式とは独立。 */
export function formatRecordMove(
    notation: MoveDisplayNotation,
    usi: string,
    mover: Player,
    board: BoardState,
    prevTo?: Square,
): string {
    if (notation === "japanese") return formatMoveSimple(usi, mover, board, prevTo);
    const mark = mover === "sente" ? "☗" : "☖";
    return `${mark} ${formatWesternMove(usi, mover, board)}`;
}

/**
 * 読み筋・読みの見出しの 1 手の書き方。移動元の「(77)」を省き（2 行に多くの手を入れる）、「同　歩」の
 * 全角の空きを詰める（読み筋は 1 手ずつ折り返さずに並べるので、空きがあると 1 手が間延びする）。
 */
export function pvMoveText(displayText: string): string {
    return displayText.replace(/\(\d+\)$/, "").replace("同　", "同");
}

/**
 * USI形式の指し手から移動先マスを取得
 * @param usiMove "7g7f" or "P*5e" or "7g7f+" or "pass"
 * @returns 移動先マス（例: "7f"）、パス手の場合は undefined
 */
export function parseToSquare(usiMove: string): Square | undefined {
    if (!usiMove || usiMove.length < 4) return undefined;

    // パス手の場合は移動先マスがない
    if (usiMove.toLowerCase() === "pass") return undefined;

    // 駒打ち: "P*5e"
    if (usiMove[1] === "*") {
        return usiMove.slice(2, 4) as Square;
    }

    // 通常移動: "7g7f" or "7g7f+"
    return usiMove.slice(2, 4) as Square;
}

/**
 * 駒種と成り状態から日本語駒名を取得
 */
export function getPieceName(pieceType: PieceType, promoted: boolean): string {
    if (promoted) {
        return PROMOTED_NAMES[pieceType] ?? PIECE_NAMES[pieceType];
    }
    return PIECE_NAMES[pieceType] ?? pieceType;
}

/**
 * USI形式のマス座標を数字形式に変換（移動元表示用）
 * @param sq "7g" のようなUSI形式マス座標
 * @returns "77" のような数字表記
 */
export function squareToDigits(sq: string): string {
    if (!sq || sq.length < 2) {
        return sq ?? ""; // フォールバック
    }
    const file = sq[0]; // 1-9
    const rankChar = sq[1]; // 'a'-'i'
    const rank = rankChar.charCodeAt(0) - 96; // a=1, b=2, ..., i=9
    return `${file}${rank}`;
}

/**
 * USI形式の指し手を簡易表示形式に変換（UI表示用）
 *
 * 正式KIF形式との違い:
 * - 先手後手: ▲△ → ☗☖（Unicode駒記号）
 * - 筋: 全角（７）→ 半角（7）
 *
 * @param usiMove USI形式の指し手（例: "7g7f", "P*5e", "7g7f+", "pass"）
 * @param turn 手番
 * @param board 現在の盤面状態（指し手適用前）
 * @param prevTo 直前の移動先マス（「同」表記判定用）
 * @returns 簡易表示形式の指し手文字列（例: "☗7六歩(77)"）
 */
export function formatMoveSimple(
    usiMove: string,
    turn: Player,
    board: BoardState,
    prevTo?: Square,
): string {
    const mark = turn === "sente" ? "☗" : "☖";

    // パス手の処理
    if (usiMove?.toLowerCase() === "pass") {
        return `${mark}パス`;
    }

    if (!usiMove || usiMove.length < 4) {
        return `${mark}${usiMove}`; // フォールバック
    }

    // 駒打ち: "P*5e"
    if (usiMove[1] === "*") {
        const pieceChar = usiMove[0].toUpperCase() as PieceType;
        const to = usiMove.slice(2, 4);
        const toSimple = squareToSimple(to);
        const pieceName = PIECE_NAMES[pieceChar] ?? pieceChar;
        // 連盟の表記に合わせ、盤上の同じ駒もそこへ動けるときだけ「打」を書く（KIF の書き出しは常に書く）。
        const dropText = dropNeedsMarker(board, pieceChar, turn, to as Square) ? "打" : "";
        return `${mark}${toSimple}${pieceName}${dropText}`;
    }

    // 通常移動: "7g7f" or "7g7f+"
    const from = usiMove.slice(0, 2) as Square;
    const to = usiMove.slice(2, 4) as Square;
    const promotes = usiMove.endsWith("+");
    const piece: Piece | null = board[from];

    if (!piece) {
        // 盤面に駒がない場合（エラーケース）はUSI形式をそのまま返す
        return `${mark}${usiMove}`;
    }

    // 「同」表記判定：直前の移動先と今回の移動先が同じ場合
    const toSimple = prevTo === to ? SAME_SQUARE_TEXT : squareToSimple(to);

    // 駒名を取得（移動前の状態で判定）
    const pieceName = getPieceName(piece.type, piece.promoted ?? false);

    // 成れる手で成らなかったときは「不成」と書く（日本将棋連盟の表記。KIF の書き出しでは書かない）。
    const promoteText = promotes ? "成" : canPromoteOnMove(board, from, to) ? "不成" : "";

    // 移動元座標
    const fromDigits = squareToDigits(from);

    // 移動元の (69) を省いて見せる場所があるので、どの駒が動いたかを相対表記（左・右・上など）でも示す。
    const relative = relativeMoveNotation(board, from, to);

    return `${mark}${toSimple}${pieceName}${relative}${promoteText}(${fromDigits})`;
}

/**
 * 指せなかった手を、利用者に見せる棋譜の表記にする（例: "☖9九香(11)"）。
 * 移動元に駒が無い手でも USI は出さず、移動先と移動元だけを示す（"☖9九(11)"）。
 * `position` はその手を指す直前の局面。
 */
export function formatRejectedMove(
    usiMove: string,
    position: Pick<PositionState, "board" | "turn">,
    prevTo?: Square,
): string {
    const boardMove = /^([1-9][a-i])([1-9][a-i])(\+?)$/.exec(usiMove);
    if (!boardMove || position.board[boardMove[1] as Square]) {
        return formatMoveSimple(usiMove, position.turn, position.board, prevTo);
    }
    const mark = position.turn === "sente" ? "☗" : "☖";
    const toText = prevTo === boardMove[2] ? SAME_SQUARE_TEXT : squareToSimple(boardMove[2]);
    const promoteText = boardMove[3] ? "成" : "";
    return `${mark}${toText}${promoteText}(${squareToDigits(boardMove[1])})`;
}

/**
 * USI形式のマス座標を簡易表示形式に変換
 * @param sq "5e" のようなUSI形式マス座標
 * @returns "5五" のような半角数字+漢数字表記
 */
function squareToSimple(sq: string): string {
    if (!sq || sq.length < 2) {
        return sq ?? ""; // フォールバック
    }
    const file = sq[0]; // 半角数字のまま
    const rankChar = sq[1]; // 'a'-'i'
    const rank = rankChar.charCodeAt(0) - 96; // a=1, b=2, ..., i=9

    if (rank < 1 || rank > 9) {
        return sq; // フォールバック
    }

    return `${file}${RANK_KANJI[rank]}`;
}

// ============================================================
// PV（読み筋）変換機能
// ============================================================

/** PV変換結果 */
export interface PvDisplayMove {
    /** USI形式の指し手 */
    usiMove: string;
    /** 簡易表示用文字列（例: "☗7六歩"） */
    displayText: string;
    /** 手番 */
    turn: Player;
}

/**
 * USI形式のPVを表示用に変換
 *
 * @param pv USI形式の指し手配列（パス手 "pass" を含む可能性あり）
 * @param position 現在局面（PV開始時点の局面）
 * @param notation 指し手の書き方
 * @param previousMove 開始局面の直前の手（USI）。渡すと、最初の手も「同」と書ける
 * @returns 表示用PV配列
 */
export function convertPvToDisplay(
    pv: string[],
    position: PositionState,
    notation: MoveDisplayNotation = "japanese",
    previousMove = "",
): PvDisplayMove[] {
    const result: PvDisplayMove[] = [];
    let currentPosition = position;
    let prevTo = parseToSquare(previousMove);

    for (const usiMove of pv) {
        const turn = currentPosition.turn;
        const board = currentPosition.board;

        // 簡易表示形式に変換（パス手も正しく処理される）
        const displayText = formatRecordMove(notation, usiMove, turn, board, prevTo);

        result.push({
            usiMove,
            displayText,
            turn,
        });

        // 次の手のために局面を進める
        const moveResult = applyMoveAllowingStudyPass(currentPosition, usiMove, {
            validateTurn: false,
        });
        if (!moveResult.ok) {
            // 無効な手の場合は残りを処理せずに終了
            break;
        }
        currentPosition = moveResult.next;
        // パス手の場合は prevTo をリセット（パス後の手では「同」表記を使わない）
        if (usiMove.toLowerCase() === "pass") {
            prevTo = undefined;
        } else {
            prevTo = parseToSquare(usiMove);
        }
    }

    return result;
}

/**
 * 定跡の手。先後の印は付けない。`previousMove` は直前の手（USI）で、その手が見える並びの中で渡すと、
 * 「同」と書ける。
 */
export function formatBookMove(
    { turn, board }: Pick<PositionState, "turn" | "board">,
    usi: string,
    notation: MoveDisplayNotation,
    previousMove?: string | null,
): string {
    const prevTo = parseToSquare(previousMove ?? "");
    return pvMoveText(formatRecordMove(notation, usi, turn, board, prevTo))
        .slice(1)
        .trim();
}

/** 駒の名前。英字の表記では、棋譜と同じ 1 字の記号。 */
export const pieceLabel = (
    notation: MoveDisplayNotation,
    pieceType: PieceType,
    promoted = false,
): string =>
    notation === "western"
        ? `${promoted ? "+" : ""}${pieceType}`
        : getPieceName(pieceType, promoted);

export const squareLabel = (notation: MoveDisplayNotation, square: string): string =>
    notation === "western" ? squareToDigits(square) : squareToSimple(square);

export function withTurnMark(turn: Player, move: string): string {
    return (turn === "sente" ? "☗" : "☖") + move;
}

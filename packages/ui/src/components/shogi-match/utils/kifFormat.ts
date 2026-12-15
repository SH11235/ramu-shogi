/**
 * KIF形式変換ユーティリティ
 *
 * USI形式の指し手を日本語KIF形式に変換する
 */

import type { BoardState, Piece, PieceType, Player, PositionState, Square } from "@shogi/app-core";
import {
    applyMoveAllowingStudyPass,
    canPromoteOnMove,
    dropNeedsMarker,
    formatWesternMove,
    relativeMoveNotation,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { MoveDisplayNotation } from "../moveDisplayNotation";
import { needsKifCommentEscape, parseSfen } from "./kifParser";

/** 手数不明の詰みを表す evalMate センチネル。符号は勝つ側を先手視点で表す。 */
export const MATE_WITHOUT_PLY = Number.POSITIVE_INFINITY;

/**
 * 手数不明の詰みのワイヤ表現。JSON は Infinity を送れないため、解析 snapshot の
 * POST / GET では内部表現の ±Infinity をこの有限センチネルに符号化する。
 * バックエンド (ramu-shogi-backend) の MATE_WITHOUT_PLY_SENTINEL と一致させること。
 * この値は evalMate 空間の予約値であり、現実の詰み手数 (高々数百) とは衝突しない。
 * (rshogi-csa-live-viewer.tsx の MATE_EVAL_SENTINEL は evalCp 空間の別物で偶然同値)
 */
export const MATE_WITHOUT_PLY_WIRE = 100_000;

const isMateWithoutPly = (evalMate: number): boolean => !Number.isFinite(evalMate);

/** 内部表現の evalMate (±Infinity=手数不明の詰み) をワイヤ用の有限センチネルへ符号化する。 */
export const encodeEvalMateForWire = (evalMate: number | null): number | null => {
    if (evalMate === MATE_WITHOUT_PLY) return MATE_WITHOUT_PLY_WIRE;
    if (evalMate === -MATE_WITHOUT_PLY) return -MATE_WITHOUT_PLY_WIRE;
    // 予約センチネルと同値の有限詰み手数 (KIF import の「詰100000手」等の異常入力) は
    // 1 手内側へ丸め、復元時に mate-without-ply と誤認されないようにする。
    if (evalMate === MATE_WITHOUT_PLY_WIRE) return MATE_WITHOUT_PLY_WIRE - 1;
    if (evalMate === -MATE_WITHOUT_PLY_WIRE) return -(MATE_WITHOUT_PLY_WIRE - 1);
    return evalMate;
};

/** ワイヤのセンチネルを内部表現 (±Infinity) へ復元する。 */
export const decodeEvalMateFromWire = (evalMate: number | null): number | null => {
    if (evalMate === MATE_WITHOUT_PLY_WIRE) return MATE_WITHOUT_PLY;
    if (evalMate === -MATE_WITHOUT_PLY_WIRE) return -MATE_WITHOUT_PLY;
    return evalMate;
};

/**
 * JSON.stringify 用 replacer。snapshot payload 内の全 `evalMate` フィールド (entry 直下と
 * multiPv 配下の両方) の ±Infinity を有限センチネルへ符号化する。フィールド追加時の
 * 符号化漏れを構造的に防ぐため、個別マッピングではなく境界の replacer で一括処理する。
 */
export const encodeSnapshotEvalMateReplacer = (key: string, value: unknown): unknown =>
    key === "evalMate" && typeof value === "number" ? encodeEvalMateForWire(value) : value;

/** JSON.parse 用 reviver。全 `evalMate` フィールドのセンチネルを ±Infinity へ復元する。 */
export const decodeSnapshotEvalMateReviver = (key: string, value: unknown): unknown =>
    key === "evalMate" && typeof value === "number" ? decodeEvalMateFromWire(value) : value;

/** 単一PVの評価値情報 */
export interface PvEvalInfo {
    /** PV番号（1-indexed） */
    multipv: number;
    /** 評価値（センチポーン） */
    evalCp?: number;
    /** 詰み手数 */
    evalMate?: number;
    /** 探索深さ */
    depth?: number;
    /** 読み筋（USI形式） */
    pv?: string[];
}

/** KIF形式の指し手情報 */
export interface KifMove {
    /** 手数（1始まり） */
    ply: number;
    /** その手を指した側。省略時は手数の偶奇で決める (奇数 = 先手)。 */
    mover?: Player;
    /** KIF形式の指し手文字列（例: "▲７六歩(77)"）- エクスポート用 */
    kifText: string;
    /** 簡易表示用文字列（例: "☗7六歩(77)"）- UI表示用 */
    displayText: string;
    /** USI形式の指し手（内部保持用） */
    usiMove: string;
    /** 評価値（センチポーン） */
    evalCp?: number;
    /** 詰み手数（正=勝ち、負=負け） */
    evalMate?: number;
    /** 探索深さ */
    depth?: number;
    /** 消費時間（ミリ秒） */
    elapsedMs?: number;
    /** 読み筋（USI形式の指し手配列） */
    pv?: string[];
    /** 複数PV用の評価値配列 */
    multiPvEvals?: PvEvalInfo[];
    /** 対局中の AI がこの手を決めるまでに読んだ深さ・局面数 */
    engineSearch?: EngineSearchSummary;
}

export interface EngineSearchSummary {
    depth?: number;
    seldepth?: number;
    nodes?: number;
    nps?: number;
    timeMs?: number;
    /** 評価値（先手視点） */
    scoreCp?: number;
    /** 詰み手数（先手視点） */
    scoreMate?: number;
    /** 読み筋（USI形式。先頭はこの手そのもの） */
    pv?: string[];
    /** 実際に使ったスレッド数 */
    threads?: number;
}

/** 探索の統計の、数でない値（Desktop の外部 USI から届く null など）を「無し」にする。 */
const numberOrUndefined = (value: unknown): number | undefined =>
    typeof value === "number" && !Number.isNaN(value) ? value : undefined;

/**
 * 探索の統計（info や手を決めたときのまとめ）を、表示に使う形に直す。評価値は指した（考えている）側の
 * 視点で届くので、先手視点に直す。
 */
export function toEngineSearchSummary(
    stats: {
        depth?: number | null;
        seldepth?: number | null;
        nodes?: number | null;
        nps?: number | null;
        timeMs?: number | null;
        scoreCp?: number | null;
        scoreMate?: number | null;
        pv?: string[] | null;
        threads?: number | null;
    },
    mover: Player,
): EngineSearchSummary {
    const sign = mover === "sente" ? 1 : -1;
    const scoreCp = numberOrUndefined(stats.scoreCp);
    const scoreMate = numberOrUndefined(stats.scoreMate);
    return {
        depth: numberOrUndefined(stats.depth),
        seldepth: numberOrUndefined(stats.seldepth),
        nodes: numberOrUndefined(stats.nodes),
        nps: numberOrUndefined(stats.nps),
        timeMs: numberOrUndefined(stats.timeMs),
        scoreCp: scoreCp === undefined ? undefined : sign * scoreCp,
        scoreMate: normalizeEngineMateScore(scoreMate, sign),
        pv: Array.isArray(stats.pv) ? stats.pv : undefined,
        threads: numberOrUndefined(stats.threads),
    };
}

/** 評価値の履歴（グラフ用） */
export interface EvalHistory {
    ply: number;
    /**
     * その手を指した側。省略時は手数の偶奇で決める (奇数 = 先手)。
     * 後手番から始まる棋譜では偶奇と一致しないので、棋譜ツリーから作るときは必ず入れる。
     */
    mover?: Player;
    /** 評価値（センチポーン）。null = 詰み or 未計算 */
    evalCp: number | null;
    /** 詰み手数。null = 詰みなし */
    evalMate: number | null;
}

// ============================================================
// 漢数字テーブル
// ============================================================

/** 筋（ファイル）の漢数字：1〜9 */
const FILE_KANJI: readonly string[] = ["", "１", "２", "３", "４", "５", "６", "７", "８", "９"];

/** 段（ランク）の漢数字：1〜9 (a=1, b=2, ..., i=9) */
const RANK_KANJI: readonly string[] = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

/** 同一マスへの移動を表す表記（全角スペースを含む） */
const SAME_SQUARE_TEXT = "同　";

// ============================================================
// 駒名テーブル
// ============================================================

/** 駒種 → 日本語名（通常） */
const PIECE_NAMES: Readonly<Record<PieceType, string>> = {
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

const HIRATE_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const normalizeStartSfen = (sfen?: string): string | null => {
    if (!sfen) return null;
    const trimmed = sfen.trim();
    if (!trimmed) return null;
    const parsed = parseSfen(trimmed);
    return parsed.sfen || null;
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
function squareToDigits(sq: string): string {
    if (!sq || sq.length < 2) {
        return sq ?? ""; // フォールバック
    }
    const file = sq[0]; // 1-9
    const rankChar = sq[1]; // 'a'-'i'
    const rank = rankChar.charCodeAt(0) - 96; // a=1, b=2, ..., i=9
    return `${file}${rank}`;
}

/**
 * USI形式の指し手をKIF形式に変換
 *
 * @param usiMove USI形式の指し手（例: "7g7f", "P*5e", "7g7f+", "pass"）
 * @param turn 手番
 * @param board 現在の盤面状態（指し手適用前）
 * @param prevTo 直前の移動先マス（「同」表記判定用）
 * @returns KIF形式の指し手文字列（例: "▲７六歩(77)"）
 */
export function formatMoveToKif(
    usiMove: string,
    turn: Player,
    board: BoardState,
    prevTo?: Square,
): string {
    const mark = turn === "sente" ? "▲" : "△";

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
        const toKanji = squareToKanji(to);
        const pieceName = PIECE_NAMES[pieceChar] ?? pieceChar;
        return `${mark}${toKanji}${pieceName}打`;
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
    const toKanji = prevTo === to ? SAME_SQUARE_TEXT : squareToKanji(to);

    // 駒名を取得（移動前の状態で判定）
    const pieceName = getPieceName(piece.type, piece.promoted ?? false);

    // KIF（柿木形式）は不成を書かない。書くと cshogi など外部のツールが読み飛ばす。
    const promoteText = promotes ? "成" : "";

    // 移動元座標
    const fromDigits = squareToDigits(from);

    return `${mark}${toKanji}${pieceName}${promoteText}(${fromDigits})`;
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

/** 手順 `moves` の `index` 番目（0 始まり）の手を、`start` から並べた直前の局面で `formatRejectedMove` にする。 */
export function formatRejectedMoveInLine(
    start: PositionState,
    moves: readonly string[],
    index: number,
): string {
    let position = start;
    for (const move of moves.slice(0, index)) {
        const applied = applyMoveAllowingStudyPass(position, move, { validateTurn: false });
        if (!applied.ok) break;
        position = applied.next;
    }
    const previous = index > 0 ? parseToSquare(moves[index - 1]) : undefined;
    return formatRejectedMove(moves[index], position, previous);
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

/** 詰みの手数を文の引数にする（手数の分からない詰みは "none"）。 */
export function matePliesArg(scoreMate: number): string {
    return Math.abs(scoreMate) === MATE_WITHOUT_PLY ? "none" : String(Math.abs(scoreMate));
}

function isMateScore(scoreMate?: number | null): scoreMate is number {
    return (
        scoreMate != null &&
        (Number.isInteger(scoreMate) || Math.abs(scoreMate) === MATE_WITHOUT_PLY)
    );
}

/** 詰みを画面の表記にする（「☗詰み7手」。英語は「mate 7」「mate -16」）。詰みでなければ空文字。 */
export function formatMateScore(scoreMate?: number | null): string {
    if (!isMateScore(scoreMate)) return "";
    return t("match.kifuEval.mateScore", {
        winner: mateScoreSide(scoreMate),
        plies: matePliesArg(scoreMate),
    });
}

/** 詰みを、詰ませる側の印を付けずに書く（「詰み7手」。英語は「mate 7」「mate -16」）。印を別に置く欄で使う。 */
export function formatMateDistance(scoreMate?: number | null): string {
    if (!isMateScore(scoreMate)) return "";
    return t("match.kifuEval.mateDistance", {
        winner: mateScoreSide(scoreMate),
        plies: matePliesArg(scoreMate),
    });
}

/** USI の info と同じ「mate 7」「mate -16」の表記（エンジンのログ用。表示言語に依らない）。 */
export function formatUsiMateScore(scoreMate?: number | null): string {
    if (scoreMate === MATE_WITHOUT_PLY) return "mate +";
    if (scoreMate === -MATE_WITHOUT_PLY) return "mate -";
    if (Object.is(scoreMate, -0)) return "mate -0";
    return Number.isInteger(scoreMate) ? `mate ${scoreMate}` : "";
}

export function normalizeEngineMateScore(scoreMate: number | undefined, sign: 1 | -1) {
    if (scoreMate === undefined) return undefined;
    // mate 0 は、探索開始時の手番側がすでに詰んでいることを表す。
    return (scoreMate === 0 ? -0 : scoreMate) * sign;
}

export function mateScoreSide(scoreMate: number): Player {
    return scoreMate < 0 || Object.is(scoreMate, -0) ? "gote" : "sente";
}

/** 表示する先手視点の評価値が、どちらに傾いているか。互角・値なしは null。 */
export function kifuEvalAdvantage(evalCp?: number | null, evalMate?: number | null): Player | null {
    if (isMateScore(evalMate)) return mateScoreSide(evalMate);
    if (evalCp == null || !Number.isFinite(evalCp)) return null;
    const value = Math.round(evalCp);
    return value > 0 ? "sente" : value < 0 ? "gote" : null;
}

/** 評価値を表示用に整形する（例: "+50"、詰みは "☗詰み3手"）。 */
export function formatEval(evalCp?: number, evalMate?: number, _ply?: number): string {
    const mateScore = formatMateScore(evalMate);
    if (mateScore) return mateScore;
    if (evalCp == null || !Number.isFinite(evalCp)) {
        return "";
    }

    // エンジンが出した値 (センチポーン) をそのまま整数で表示する。
    const value = Math.round(evalCp);
    return value >= 0 ? `+${value}` : String(value);
}

/**
 * 評価値のツールチップ用の詳細情報を生成
 *
 * 評価値は先手視点に正規化されていることを前提とする:
 * - evalCp > 0: 先手有利
 * - evalCp < 0: 後手有利
 *
 * @param evalCp 評価値（センチポーン、先手視点）
 * @param evalMate 通常探索の mate スコア（先手視点）
 * @param _ply 手数（後方互換性のため残すが使用しない）
 * @param depth 探索深さ
 * @returns ツールチップ用の情報オブジェクト
 */
export function getEvalTooltipInfo(
    evalCp?: number,
    evalMate?: number,
    _ply?: number,
    depth?: number,
): {
    /** メイン説明（例: "☗先手有利"） */
    description: string;
    /** 詳細値（例: "+150cp"） */
    detail: string;
    /** 探索深さ（例: "深さ20"） */
    depthText: string | null;
    /** 有利な側（"sente" | "gote" | null） */
    advantage: "sente" | "gote" | null;
} {
    const mateScore = formatMateScore(evalMate);
    if (evalMate != null && mateScore) {
        return {
            description: mateScore,
            detail: "",
            depthText: depth !== undefined ? t("match.kifuEval.tooltipDepth", { depth }) : null,
            advantage: mateScoreSide(evalMate),
        };
    }

    // 通常の評価値
    if (evalCp !== undefined && evalCp !== null) {
        const absValue = Math.abs(evalCp);
        const isSenteAdvantage = evalCp >= 0;
        const mark = isSenteAdvantage ? "☗" : "☖";
        const sideName = isSenteAdvantage ? t("common.senteLabel") : t("common.goteLabel");

        // 優勢度の表現
        let levelText: string;
        if (absValue < 100) {
            levelText = t("match.kifuEval.evenLabel");
        } else if (absValue < 300) {
            levelText = t("match.kifuEval.slightAdvantage", { mark, side: sideName });
        } else if (absValue < 600) {
            levelText = t("match.kifuEval.advantage", { mark, side: sideName });
        } else if (absValue < 1000) {
            levelText = t("match.kifuEval.strongAdvantage", { mark, side: sideName });
        } else {
            levelText = t("match.kifuEval.decisiveAdvantage", { mark, side: sideName });
        }

        return {
            description: levelText,
            detail: `${evalCp >= 0 ? "+" : ""}${evalCp}cp`,
            depthText: depth !== undefined ? t("match.kifuEval.tooltipDepth", { depth }) : null,
            advantage: absValue < 100 ? null : isSenteAdvantage ? "sente" : "gote",
        };
    }

    return {
        description: t("match.kifuEval.unavailableLabel"),
        detail: "",
        depthText: null,
        advantage: null,
    };
}

/**
 * 評価値をグラフ用Y座標に変換
 * @param evalCp 評価値（センチポーン）
 * @param evalMate 詰み手数
 * @param height グラフの高さ
 * @param clampValue 評価値のクランプ範囲（デフォルト: ±2000cp）
 * @returns Y座標（0 = 上端、height = 下端）
 */
export function evalToY(
    evalCp: number | null | undefined,
    evalMate: number | null | undefined,
    height: number,
    clampValue = 2000,
): number {
    const center = height / 2;

    // 詰みの場合は上端または下端に固定
    if (evalMate !== undefined && evalMate !== null) {
        return mateScoreSide(evalMate) === "sente" ? 4 : height - 4; // 少しマージンを取る
    }

    if (evalCp === undefined || evalCp === null) {
        return center; // 未計算は中央
    }

    // 評価値をクランプして正規化
    const clamped = Math.max(-clampValue, Math.min(clampValue, evalCp));
    // 正の値は上（Y小）、負の値は下（Y大）
    const normalized = -clamped / clampValue; // -1 ~ +1
    return center + normalized * (center - 4); // マージン考慮
}

/** multiPvEvals変換用の入力データ（KifuNode.multiPvEvalsから正規化後） */
export interface MultiPvNodeData {
    scoreCp?: number;
    scoreMate?: number;
    depth?: number;
    pv?: string[];
}

/** 評価値と消費時間を含むノードデータ */
export interface NodeData {
    scoreCp?: number;
    scoreMate?: number;
    depth?: number;
    elapsedMs?: number;
    pv?: string[];
    /** 複数PV用の評価値配列（インデックス=multipv-1） */
    multiPvEvals?: (MultiPvNodeData | undefined)[];
    engineSearch?: EngineSearchSummary;
}

/**
 * 複数の指し手をKIF形式に一括変換
 *
 * @param moves USI形式の指し手配列
 * @param boardHistory 各手直前の盤面状態の配列（moves と同じ長さ）
 * @param nodeDataMap 手数 → 評価値・消費時間のマップ（オプション）
 * @param startTurn 1 手目を指す側（省略時は先手。後手番から始まる棋譜では "gote"）
 * @returns KifMove の配列
 */
export function convertMovesToKif(
    moves: string[],
    boardHistory: BoardState[],
    nodeDataMap?: Map<number, NodeData>,
    startTurn: Player = "sente",
    notation: MoveDisplayNotation = "japanese",
): KifMove[] {
    const kifMoves: KifMove[] = [];
    let prevTo: Square | undefined;

    for (let i = 0; i < moves.length; i++) {
        const ply = i + 1;
        const turn: Player = i % 2 === 0 ? startTurn : startTurn === "sente" ? "gote" : "sente";
        const board = boardHistory[i];
        const nodeData = nodeDataMap?.get(ply);
        const move = moves[i];

        // パス手の場合は盤面履歴がなくても処理可能
        const isPassMove = move?.toLowerCase() === "pass";

        if (!board && !isPassMove) {
            // 盤面履歴がなく、パス手でもない場合はスキップ
            continue;
        }

        // パス手の場合は空の盤面でも処理できる（formatMoveToKif/formatMoveSimpleがパスを特別処理する）
        const effectiveBoard = board ?? ({} as BoardState);
        const kifText = formatMoveToKif(move, turn, effectiveBoard, prevTo);
        const displayText = formatRecordMove(notation, move, turn, effectiveBoard, prevTo);

        // multiPvEvals を PvEvalInfo[] に変換
        let multiPvEvals: PvEvalInfo[] | undefined;
        if (nodeData?.multiPvEvals && nodeData.multiPvEvals.length > 0) {
            multiPvEvals = [];
            for (let mpvIndex = 0; mpvIndex < nodeData.multiPvEvals.length; mpvIndex++) {
                const mpvData = nodeData.multiPvEvals[mpvIndex];
                if (mpvData) {
                    multiPvEvals.push({
                        multipv: mpvIndex + 1,
                        evalCp: mpvData.scoreCp,
                        evalMate: mpvData.scoreMate,
                        depth: mpvData.depth,
                        pv: mpvData.pv,
                    });
                }
            }
            // 空配列の場合は undefined にする
            if (multiPvEvals.length === 0) {
                multiPvEvals = undefined;
            }
        }

        kifMoves.push({
            ply,
            mover: turn,
            kifText,
            displayText,
            usiMove: moves[i],
            evalCp: nodeData?.scoreCp,
            evalMate: nodeData?.scoreMate,
            depth: nodeData?.depth,
            elapsedMs: nodeData?.elapsedMs,
            pv: nodeData?.pv,
            multiPvEvals,
            engineSearch: nodeData?.engineSearch,
        });

        // 次の「同」判定用に移動先を記録
        prevTo = parseToSquare(moves[i]);
    }

    return kifMoves;
}

// ============================================================
// KIFファイル形式エクスポート
// ============================================================

/** KIFファイルエクスポート用のオプション */
interface KifExportOptions {
    /** 先手の名前 */
    senteName?: string;
    /** 後手の名前 */
    goteName?: string;
    /** 手合割（デフォルト: "平手"） */
    handicap?: string;
    /** 開始日時 */
    startTime?: Date | string;
    /** 終了日時 */
    endTime?: Date | string;
    /** 対局場所 */
    place?: string;
    /** 持ち時間（秒） */
    timeLimit?: number;
    /** 秒読み（秒） */
    byoyomi?: number;
    /** 評価値をコメントとして出力するか */
    includeEval?: boolean;
    /** 開始局面（SFEN形式） */
    startSfen?: string;
    moveNumberOffset?: number;
    /**
     * 手ごとのコメント（手数 → コメント。0 は開始局面）。`*` で始まるコメント行として出す。
     * 空のコメントは出さない。
     */
    comments?: ReadonlyMap<number, string>;
    /** 終局。無ければ指し手だけを書く */
    ending?: KifEnding;
}

/**
 * 終局の書き方。specialMove は最終手の次の手数に書く終局語（投了・詰み等）で、終局語が局面と
 * 合わないときは省く。summary は「まで N手で」に続く文（例: 「先手の勝ち」「千日手」）。
 * comment は「まで」の行の後に書くコメント
 */
export interface KifEnding {
    specialMove?: string;
    summary?: string;
    comment?: string;
}

export function formatKifEndingLines(ending: KifEnding, lastPly: number): string[] {
    const lines: string[] = [];
    if (ending.specialMove) {
        lines.push(`${(lastPly + 1).toString().padStart(4, " ")} ${ending.specialMove}`);
    }
    if (ending.summary) lines.push(`まで${lastPly}手で${ending.summary}`);
    return [...lines, ...formatCommentLines(ending.comment)];
}

/**
 * コメントを KIF のコメント行（1 行ごとに `*` を付ける）にする。
 *
 * 解析情報の印と同じ形になる本文は、空白を挟んで区別する。
 */
function formatCommentLines(comment: string | undefined): string[] {
    if (!comment || comment.trim() === "") return [];
    return comment
        .split(/\r?\n/)
        .map((line) => (needsKifCommentEscape(line) ? `* ${line}` : `*${line}`));
}

/**
 * ミリ秒を KIF 形式の時間表記に変換
 * @param ms ミリ秒
 * @returns "m:ss" 形式（例: "0:05", "1:30"）
 */
function formatMoveTime(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * ミリ秒を累計時間表記に変換
 * @param ms ミリ秒
 * @returns "hh:mm:ss" 形式（例: "00:00:05", "01:30:00"）
 */
function formatCumulativeTime(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * 1手をKIFファイル形式でフォーマット
 *
 * @param ply 手数
 * @param usiMove USI形式の指し手
 * @param board 指し手適用前の盤面
 * @param prevTo 直前の移動先マス（「同」表記判定用）
 * @param elapsedMs 消費時間（ミリ秒）
 * @param cumulativeMs 累計時間（ミリ秒）
 * @returns KIFファイル形式の1行（例: "   1 ２六歩(27)   ( 0:05/00:00:05)"）
 */
function formatMoveForKifFile(
    ply: number,
    usiMove: string,
    board: BoardState,
    prevTo?: Square,
    elapsedMs?: number,
    cumulativeMs?: number,
): string {
    const plyStr = ply.toString().padStart(4, " ");
    const moveTime = formatMoveTime(elapsedMs ?? 0);
    const cumTime = formatCumulativeTime(cumulativeMs ?? 0);
    const timeStr = `(${moveTime.padStart(5, " ")}/${cumTime})`;

    // パス（変則ルールの手）。`pass` は 4 文字なので、通常の移動として読まないよう先に見る。
    if (usiMove?.toLowerCase() === "pass") {
        return `${plyStr} パス     ${timeStr}`;
    }

    if (!usiMove || usiMove.length < 4) {
        return `${plyStr} ${usiMove}`;
    }

    // 駒打ち: "P*5e"
    if (usiMove[1] === "*") {
        const pieceChar = usiMove[0].toUpperCase() as PieceType;
        const to = usiMove.slice(2, 4);
        const toKanji = squareToKanji(to);
        const pieceName = PIECE_NAMES[pieceChar] ?? pieceChar;
        // 駒打ちの場合は「打」を付ける
        return `${plyStr} ${toKanji}${pieceName}打     ${timeStr}`;
    }

    // 通常移動: "7g7f" or "7g7f+"
    const from = usiMove.slice(0, 2) as Square;
    const to = usiMove.slice(2, 4) as Square;
    const promotes = usiMove.endsWith("+");
    const piece: Piece | null = board[from];

    if (!piece) {
        return `${plyStr} ${usiMove}`;
    }

    // 「同」表記判定
    const toKanji = prevTo === to ? SAME_SQUARE_TEXT : squareToKanji(to);

    // 駒名を取得
    const pieceName = getPieceName(piece.type, piece.promoted ?? false);

    // KIF（柿木形式）は不成を書かない。書くと cshogi など外部のツールが読み飛ばす。
    const promoteText = promotes ? "成" : "";

    // 移動元を数字で表示
    const fromDigits = squareToDigits(from);

    return `${plyStr} ${toKanji}${pieceName}${promoteText}(${fromDigits})   ${timeStr}`;
}

/**
 * 評価値をコメント形式でフォーマット
 * @param evalCp 評価値（センチポーン）
 * @param evalMate 詰み手数
 * @param depth 探索深さ
 * @returns コメント文字列（例: "*評価値=+50 (深さ20)"）
 */
function formatEvalComment(evalCp?: number, evalMate?: number, depth?: number): string | null {
    if (evalCp === undefined && evalMate === undefined) {
        return null;
    }

    let evalStr: string;
    if (evalMate !== undefined && evalMate !== null) {
        if (isMateWithoutPly(evalMate) || evalMate === 0) {
            evalStr = mateScoreSide(evalMate) === "sente" ? "詰み" : "被詰み";
        } else if (evalMate > 0) {
            evalStr = `詰${evalMate}手`;
        } else {
            evalStr = `被詰${Math.abs(evalMate)}手`;
        }
    } else if (evalCp !== undefined && evalCp !== null) {
        const value = Math.round(evalCp);
        evalStr = value >= 0 ? `+${value}` : String(value);
    } else {
        return null;
    }

    const depthStr = depth !== undefined ? ` (深さ${depth})` : "";
    return `*評価値=${evalStr}${depthStr}`;
}

/**
 * 完全なKIF形式の文字列を生成（クリップボードコピー用）
 *
 * @param kifMoves KIF形式の指し手配列（評価値・消費時間含む）
 * @param boardHistory 各手直前の盤面状態の配列
 * @param options エクスポートオプション
 * @returns KIF形式の完全な文字列
 */
export function exportToKifString(
    kifMoves: KifMove[],
    boardHistory: BoardState[],
    options: KifExportOptions = {},
): string {
    const lines: string[] = [];

    // ヘッダー
    lines.push("#KIF version=2.0 encoding=UTF-8");

    const startTime = kifDateHeader(options.startTime);
    const endTime = kifDateHeader(options.endTime);
    if (startTime) lines.push(`開始日時：${startTime}`);
    if (endTime) lines.push(`終了日時：${endTime}`);

    const normalizedStartSfen = normalizeStartSfen(options.startSfen);
    const moveNumberOffset = options.moveNumberOffset ?? 0;
    const startsFromHirate = !normalizedStartSfen || normalizedStartSfen === HIRATE_SFEN;

    // 手合割。「平手」と書くと読み込み側は開始局面行より手合割を優先して平手から始める
    lines.push(`手合割：${options.handicap ?? (startsFromHirate ? "平手" : "その他")}　　`);

    // 先手・後手
    lines.push(`先手：${options.senteName ?? ""}`);
    lines.push(`後手：${options.goteName ?? ""}`);

    // 対局場所
    if (options.place) {
        lines.push(`場所：${options.place}`);
    }

    // 持ち時間
    if (options.timeLimit !== undefined || options.byoyomi !== undefined) {
        const timeLimitStr = options.timeLimit ? `${Math.floor(options.timeLimit / 60)}分` : "0分";
        const byoyomiStr = options.byoyomi ? `${options.byoyomi}秒` : "0秒";
        lines.push(`持ち時間：${timeLimitStr}+${byoyomiStr}`);
    }

    if (!startsFromHirate) {
        lines.push(`開始局面：${normalizedStartSfen}`);
    }

    // 指し手ヘッダー
    lines.push("手数----指手---------消費時間--");
    lines.push(...formatCommentLines(options.comments?.get(0)));

    // 各手
    let prevTo: Square | undefined;
    let oddPlyCumulativeMs = 0;
    let evenPlyCumulativeMs = 0;

    for (let i = 0; i < kifMoves.length; i++) {
        const move = kifMoves[i];
        const ply = move.ply;
        const board = boardHistory[i];

        if (!board) continue;

        // 手番は 1 手ごとに替わるので、同じ偶奇の手を足せば後手から始まる局面でも指した側の累計になる
        const isOddPly = ply % 2 !== 0;
        const elapsedMs = move.elapsedMs ?? 0;
        if (isOddPly) {
            oddPlyCumulativeMs += elapsedMs;
        } else {
            evenPlyCumulativeMs += elapsedMs;
        }
        const cumulativeMs = isOddPly ? oddPlyCumulativeMs : evenPlyCumulativeMs;

        const moveLine = formatMoveForKifFile(
            ply + moveNumberOffset,
            move.usiMove,
            board,
            prevTo,
            elapsedMs,
            cumulativeMs,
        );
        lines.push(moveLine);

        // 評価値コメント（オプションで有効な場合）
        if (options.includeEval) {
            const evalComment = formatEvalComment(move.evalCp, move.evalMate, move.depth);
            if (evalComment) {
                lines.push(evalComment);
            }
        }
        lines.push(...formatCommentLines(options.comments?.get(ply)));

        prevTo = parseToSquare(move.usiMove);
    }

    if (options.ending) {
        const lastPly = (kifMoves.at(-1)?.ply ?? 0) + moveNumberOffset;
        lines.push(...formatKifEndingLines(options.ending, lastPly));
    }

    if (kifMoves.length > 0 || options.ending) {
        lines.push("");
    }

    return lines.join("\n");
}

const KIF_LOCAL_DATE =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ \t]*(?:\([日月火水木金土]\)|（[日月火水木金土]）))?(?:[ \t]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const ISO_INSTANT =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

const EPOCH_MILLIS = /^-?\d+(?:\.0+)?$/;

function hasValidCalendarTime(parts: RegExpExecArray | null): boolean {
    if (!parts) return false;
    const [, year, month, day, hour = "0", minute = "0", second = "0"] = parts;
    const calendar = new Date(0);
    calendar.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
    return (
        calendar.getUTCMonth() === Number(month) - 1 &&
        calendar.getUTCDate() === Number(day) &&
        Number(hour) <= 23 &&
        Number(minute) <= 59 &&
        Number(second) <= 59
    );
}

export function parseGameRecordDate(value: string | null | undefined): Date | undefined {
    if (!value || /[\r\n\u2028\u2029]/.test(value)) return undefined;
    // 古い対局では数値のミリ秒が SQLite の TEXT 列に小数点付きで保存されている。
    const millis = EPOCH_MILLIS.test(value);
    if (!millis && !hasValidCalendarTime(ISO_INSTANT.exec(value) ?? KIF_LOCAL_DATE.exec(value))) {
        return undefined;
    }
    const date = millis ? new Date(Number(value)) : new Date(value);
    return Number.isFinite(date.getTime()) ? date : undefined;
}

function kifDateHeader(value: Date | string | undefined): string | undefined {
    if (!value) return undefined;
    if (value instanceof Date) {
        return Number.isFinite(value.getTime()) ? formatDateTime(value) : undefined;
    }
    if (/[\r\n\u2028\u2029]/.test(value)) return undefined;
    const local = KIF_LOCAL_DATE.exec(value);
    // KIF の日付だけ・分までの値には、元にない精度を足さない。
    if (local) return hasValidCalendarTime(local) ? value : undefined;
    const date = parseGameRecordDate(value);
    return date && formatDateTime(date);
}

export function csaDateHeader(value: string | undefined): string | undefined {
    const header = kifDateHeader(value);
    const parts = header && KIF_LOCAL_DATE.exec(header);
    if (!parts) return undefined;
    const [, year, month, day, hour, minute, second] = parts;
    const date = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("/");
    // CSA V2.2 の時刻は秒まで必要。精度が分までの棋譜は日付だけを渡す。
    return second ? `${date} ${hour.padStart(2, "0")}:${minute}:${second}` : date;
}

/**
 * 日時をKIF形式でフォーマット
 */
function formatDateTime(date: Date): string {
    const y = date.getFullYear();
    const m = (date.getMonth() + 1).toString().padStart(2, "0");
    const d = date.getDate().toString().padStart(2, "0");
    const h = date.getHours().toString().padStart(2, "0");
    const min = date.getMinutes().toString().padStart(2, "0");
    const s = date.getSeconds().toString().padStart(2, "0");
    return `${y}/${m}/${d} ${h}:${min}:${s}`;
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
 * @returns 表示用PV配列
 */
export function convertPvToDisplay(pv: string[], position: PositionState): PvDisplayMove[] {
    const result: PvDisplayMove[] = [];
    let currentPosition = position;
    let prevTo: Square | undefined;

    for (const usiMove of pv) {
        const turn = currentPosition.turn;
        const board = currentPosition.board;

        // 簡易表示形式に変換（パス手も正しく処理される）
        const displayText = formatMoveSimple(usiMove, turn, board, prevTo);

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

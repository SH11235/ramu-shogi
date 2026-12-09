/**
 * KIF形式パーサー
 *
 * KIF形式の棋譜をパースしてUSI形式の指し手配列に変換する
 */

import {
    applyMoveAllowingStudyPass,
    normalizeStudyStartSfen,
    type PositionState,
    parseKifPv,
    parseStudySfen,
    type Square,
    STUDY_LIMITS,
    StudyLimitError,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { START_POSITIONS } from "../play/startPositions";

// ============================================================
// 漢数字逆引きテーブル
// ============================================================

/** 筋（ファイル）の漢数字 → 数字 */
const FILE_KANJI_TO_NUM: Readonly<Record<string, string>> = {
    "１": "1",
    "２": "2",
    "３": "3",
    "４": "4",
    "５": "5",
    "６": "6",
    "７": "7",
    "８": "8",
    "９": "9",
    // 半角数字もサポート
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    "6": "6",
    "7": "7",
    "8": "8",
    "9": "9",
};

/** 段（ランク）の漢数字 → アルファベット */
const RANK_KANJI_TO_ALPHA: Readonly<Record<string, string>> = {
    一: "a",
    二: "b",
    三: "c",
    四: "d",
    五: "e",
    六: "f",
    七: "g",
    八: "h",
    九: "i",
};

/** 日本語駒名 → USI駒文字 */
const PIECE_NAME_TO_USI: Readonly<Record<string, string>> = {
    歩: "P",
    香: "L",
    桂: "N",
    銀: "S",
    金: "G",
    角: "B",
    飛: "R",
    玉: "K",
    王: "K",
    // 成り駒
    と: "P",
    成香: "L",
    成桂: "N",
    成銀: "S",
    馬: "B",
    龍: "R",
    竜: "R",
};

// ============================================================
// パース結果の型
// ============================================================

/** 1手のパースデータ */
export interface KifMoveData {
    /** USI形式の指し手 */
    usiMove: string;
    /** 消費時間（ミリ秒） */
    elapsedMs?: number;
    /** 評価値（センチポーン） */
    evalCp?: number;
    /** 詰み手数 */
    evalMate?: number;
    /** 探索深さ */
    depth?: number;
    /** 読み筋（USI）。その手を指した後の局面から始まる（ShogiHome 形式のコメントから読む）。 */
    pv?: string[];
    comment?: string;
}

export interface KifVariation {
    /** 本譜・変化を出現順に並べた指し手の添字。-1 は開始局面。 */
    parentMoveIndex: number;
    moveData: KifMoveData[];
}

interface ParsedKifMove {
    data: KifMoveData;
    parentMoveIndex: number;
    toSquare: Square | null;
    pvText?: string;
}

interface KifParseResult {
    /** 成功したか */
    success: boolean;
    /** USI形式の指し手配列 */
    moves: string[];
    /** 各手の詳細データ（消費時間・評価値含む） */
    moveData: KifMoveData[];
    variations?: KifVariation[];
    rootComment?: string;
    /** 開始局面のSFEN（KIFに記載がある場合のみ） */
    startSfen?: string;
    /** エラーメッセージ（失敗時） */
    error?: string;
}

// ============================================================
// パーサー関数
// ============================================================

/**
 * 移動元座標（数字2桁）をUSI形式に変換
 * @param digits "77" のような数字2桁
 * @returns "7g" のようなUSI形式、またはnull
 */
function digitsToUsi(digits: string): string | null {
    if (digits.length !== 2) return null;

    const file = digits[0];
    const rank = parseInt(digits[1], 10);

    if (rank < 1 || rank > 9) return null;

    const rankAlpha = String.fromCharCode(96 + rank); // 1='a', 2='b', ..., 9='i'
    return `${file}${rankAlpha}`;
}

/**
 * KIF形式のマス座標（漢数字）をUSI形式に変換
 * @param fileChar 筋の文字（"７" など）
 * @param rankChar 段の文字（"六" など）
 * @returns "7f" のようなUSI形式、またはnull
 */
function kanjiToUsi(fileChar: string, rankChar: string): Square | null {
    const file = FILE_KANJI_TO_NUM[fileChar];
    const rankAlpha = RANK_KANJI_TO_ALPHA[rankChar];

    if (!file || !rankAlpha) return null;

    return `${file}${rankAlpha}` as Square;
}

/** 指し手行のパース結果 */
interface ParsedMoveLine {
    /** USI形式の指し手 */
    usiMove: string;
    /** 移動先マス（次の「同」判定用） */
    toSquare: Square | null;
    /** 消費時間（ミリ秒） */
    elapsedMs?: number;
}

/**
 * 時間表記をパースしてミリ秒に変換
 * @param timeStr "( 0:05/00:00:05)" または "0:05" 形式
 * @returns ミリ秒、またはundefined
 */
function parseTimeNotation(timeStr: string): number | undefined {
    // "( m:ss/hh:mm:ss)" 形式から最初の m:ss を抽出
    const match = timeStr.match(/\(\s*(\d+):(\d+)\/[\d:]+\)/);
    if (match) {
        const minutes = parseInt(match[1], 10);
        const seconds = parseInt(match[2], 10);
        return (minutes * 60 + seconds) * 1000;
    }
    return undefined;
}

/**
 * 評価値コメントをパース
 * @param line "*評価値=+50 (深さ20)" 形式（センチポーン。小数点つきの旧形式 "+0.5" も読む）
 * @returns { evalCp, evalMate, depth } またはnull
 */
function parseEvalComment(
    line: string,
): { evalCp?: number; evalMate?: number; depth?: number } | null {
    const trimmed = line.trim();
    if (!trimmed.startsWith("*評価値=")) {
        return null;
    }

    const content = trimmed.slice(5); // "*評価値=" を除去

    // 探索深さを抽出
    let depth: number | undefined;
    const depthMatch = content.match(/\(深さ(\d+)\)/);
    if (depthMatch) {
        depth = parseInt(depthMatch[1], 10);
    }

    // 詰み手数: "詰3手" or "被詰5手"
    const mateMatch = content.match(/^(詰|被詰)(\d+)手/);
    if (mateMatch) {
        const mateValue = parseInt(mateMatch[2], 10);
        const evalMate = mateMatch[1] === "詰" ? mateValue : -mateValue;
        return { evalMate, depth };
    }
    // 手数の分からない詰み: "詰み" / "被詰み"（書き出し側の formatEvalComment と対）。
    if (content.startsWith("被詰み")) return { evalMate: -Infinity, depth };
    if (content.startsWith("詰み")) return { evalMate: Infinity, depth };

    // 評価値。書式が 2 つあり、小数点の有無で見分ける:
    //   - 小数点なし（"+150" "-80" "+0"）: センチポーンの整数。いまの書き出し（formatEvalComment）。
    //   - 小数点あり（"+1.5" "-0.8" "+0.0"）: 歩 1 枚 = 1.0 の旧形式。100 倍してセンチポーンにする。
    // 旧形式は toFixed(1) で書いていたので必ず小数点が付く。だから小数点の無い値を旧形式として
    // 100 倍してはいけない（書き出して読み直すたびに 100 倍になる）。
    const evalMatch = content.match(/^([+-]?\d+)(\.\d*)?/);
    if (evalMatch) {
        const isLegacyPawnUnit = evalMatch[2] !== undefined;
        const rawCp = isLegacyPawnUnit
            ? Math.round(parseFloat(evalMatch[0]) * 100)
            : parseInt(evalMatch[1], 10);
        // 極端な値はクランプ
        const evalCp = Math.max(-10000000, Math.min(10000000, rawCp));
        return { evalCp, depth };
    }

    return null;
}

/** 解析情報の印と区別するため、書き出すときに空白を1つ挟む本文。もとの字下げも保つ。 */
export const needsKifCommentEscape = (text: string): boolean => /^ *(?:評価値=|[#*])/.test(text);

/** ShogiHome 形式のコメントから読んだ探索の情報。 */
interface SearchComment {
    evalCp?: number;
    evalMate?: number;
    depth?: number;
    /** 読み筋のテキスト（局面に照らして手順にするのは、棋譜を読み終えてから）。 */
    pvText?: string;
}

/**
 * ShogiHome 形式の探索の情報のコメント行を読む。KIF の行では `**評価値=80`・`**詰み=先手勝ち:3手`・
 * `**読み筋=△３四歩▲２二角成`・`**深さ=20` のように書かれる（評価値・詰みは先手から見た向き。
 * 読み筋はコメントを付けた手を指した後の局面からで、その手は含まない）。
 * ShogiHome のほか、rshogi の `jsonl_to_kif` もこの形で書く（読み筋に移動元 `(33)` を付ける）。
 * 詰みの手数は、ShogiHome と同じく指す前の局面から、その手を含めて数えた値のまま持つ。
 * ShogiHome の検討の結果（`*#評価値=` など）は、対局時の評価値ではないので読まない。
 */
function parseSearchComment(line: string): SearchComment | null {
    const trimmed = line.trim();
    // ShogiHome 自身は小数も読むので、小数は丸めて読む。
    const score = trimmed.match(/^\*\*評価値=([+-]?\d+(?:\.\d+)?)/);
    if (score) return { evalCp: Math.round(Number.parseFloat(score[1])) };
    const mate = trimmed.match(/^\*\*詰み=(先手勝ち|後手勝ち)(?::(\d+)手)?/);
    if (mate) {
        const plies = mate[2] !== undefined ? Number.parseInt(mate[2], 10) : Infinity;
        return { evalMate: mate[1] === "先手勝ち" ? plies : -plies };
    }
    const depth = trimmed.match(/^\*\*深さ=(\d+)/);
    if (depth) return { depth: Number.parseInt(depth[1], 10) };
    if (trimmed.startsWith("**読み筋=")) return { pvText: trimmed.slice("**読み筋=".length) };
    return null;
}

// 変化で同じ手順が再掲されたときは、同じ局面として数え、読み筋の解析にも同じ盤面を使う。
function indexStudyKifMoves(moves: readonly ParsedKifMove[]): number[] {
    const root = { index: -1, depth: 0 };
    const paths = new Map<string, typeof root>();
    const indexed: (typeof root)[] = [];
    for (const [index, move] of moves.entries()) {
        const parent = move.parentMoveIndex === -1 ? root : indexed[move.parentMoveIndex];
        const depth = parent.depth + 1;
        if (depth > STUDY_LIMITS.lineLength) throw new StudyLimitError("lineLength");
        const key = `${parent.index}:${move.data.usiMove}`;
        let path = paths.get(key);
        if (!path) {
            if (paths.size + 1 >= STUDY_LIMITS.nodesPerStudy) {
                throw new StudyLimitError("nodesPerStudy");
            }
            path = { index, depth };
            paths.set(key, path);
        }
        indexed.push(path);
    }
    return indexed.map((path) => path.index);
}

/** 移動元のない読み筋は、その手を指した局面がないと USI に変換できない。 */
function resolvePvTexts(
    startSfen: string | undefined,
    moves: ParsedKifMove[],
    studyIndexes?: number[],
): void {
    if (!moves.some((move) => move.pvText !== undefined)) return;
    let start: PositionState;
    try {
        start = parseStudySfen(normalizeStudyStartSfen(startSfen ?? "startpos"));
    } catch {
        return;
    }

    const positions = new Map<number, PositionState>();
    for (const [index, move] of moves.entries()) {
        const positionIndex = studyIndexes?.[index] ?? index;
        let position = positions.get(positionIndex);
        if (!position) {
            const parentIndex = studyIndexes?.[move.parentMoveIndex] ?? move.parentMoveIndex;
            const parent = parentIndex === -1 ? start : positions.get(parentIndex);
            if (!parent) continue;
            const applied = applyMoveAllowingStudyPass(parent, move.data.usiMove, {
                validateTurn: false,
            });
            if (!applied.ok) continue;
            position = applied.next;
            positions.set(positionIndex, position);
        }
        if (move.pvText === undefined) continue;
        const pv = parseKifPv(
            position,
            move.pvText,
            move.toSquare,
            studyIndexes ? STUDY_LIMITS.pvLength : undefined,
        );
        if (pv.length > 0) move.data.pv = pv;
    }
}

const KIF_HANDICAP_HEADER = /^手合割[:：]/;
const KIF_START_SFEN_HEADER = /^開始局面[:：]/;

function kifHeaderValue(line: string, prefix: RegExp): string | undefined {
    const match = prefix.exec(line);
    if (!match) return undefined;
    const value = line.slice(match[0].length).trim();
    return /[\r\n\u2028\u2029]/.test(value) ? undefined : value;
}

function parseStartSfenLine(line: string): string | null {
    if (kifHeaderValue(line, KIF_HANDICAP_HEADER)?.startsWith("平手")) return "startpos";
    const raw = kifHeaderValue(line, KIF_START_SFEN_HEADER);
    if (!raw) return null;
    if (raw.startsWith("平手")) {
        const parsed = parseSfen("startpos");
        return parsed.sfen || "startpos";
    }

    const parsed = parseSfen(raw);
    return parsed.sfen || null;
}

/** 明示の開始局面がないときに使う、駒落ちの手合割。 */
export function namedKifHandicapSfen(line: string): string | undefined {
    const name = kifHeaderValue(line.trim(), KIF_HANDICAP_HEADER);
    if (!name) return undefined;
    return START_POSITIONS.find((position) => position.kifAliases.includes(name))?.sfen;
}

/** 局面図（BOD）の 1 マスの駒 → SFEN の駒（先手の文字。後手は小文字にする）。 */
const BOD_PIECE_TO_SFEN: Readonly<Record<string, string>> = {
    歩: "P",
    香: "L",
    桂: "N",
    銀: "S",
    金: "G",
    角: "B",
    飛: "R",
    玉: "K",
    王: "K",
    と: "+P",
    杏: "+L",
    圭: "+N",
    全: "+S",
    馬: "+B",
    龍: "+R",
    竜: "+R",
};

const KANJI_DIGIT: Readonly<Record<string, number>> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
};

/** 持ち駒の枚数（「二」「十」「十八」）。読めなければ null。 */
function parseKanjiCount(text: string): number | null {
    if (text === "") return 1;
    // 算用数字（半角・全角）で書く書き手もある。
    if (/^[0-9０-９]+$/.test(text)) {
        const count = Number.parseInt(
            text.replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10)),
            10,
        );
        return count >= 1 ? count : null;
    }
    const match = text.match(/^(十)?([一二三四五六七八九])?$/);
    if (!match || (!match[1] && !match[2])) return null;
    return (match[1] ? 10 : 0) + (match[2] ? KANJI_DIGIT[match[2]] : 0);
}

/** 持ち駒の欄（`角　歩二　`、`なし`）を SFEN の持ち駒の並び（先手の文字）にする。読めなければ null。 */
function parseBodHand(text: string): string | null {
    const items = text.split(/[\s　]+/).filter((item) => item !== "");
    if (items.length === 0 || (items.length === 1 && items[0] === "なし")) return "";
    let sfen = "";
    for (const item of items) {
        const piece = PIECE_NAME_TO_USI[item[0]];
        const count = parseKanjiCount(item.slice(1));
        if (!piece || piece === "K" || count === null) return null;
        sfen += count > 1 ? `${count}${piece}` : piece;
    }
    return sfen;
}

/** 局面図の 1 段（`|v香 ・v銀v金 ・ ・ ・v桂v香|一`）を SFEN の 1 段にする。読めなければ null。 */
function parseBodRow(line: string): string | null {
    const match = line.match(/^\|(.+)\|/);
    if (!match) return null;
    const cells = Array.from(match[1]);
    if (cells.length !== 18) return null;
    let row = "";
    let empty = 0;
    for (let i = 0; i < 18; i += 2) {
        const [mark, name] = [cells[i], cells[i + 1]];
        if (name === "・") {
            empty += 1;
            continue;
        }
        const piece = BOD_PIECE_TO_SFEN[name];
        if (!piece || (mark !== "v" && mark !== " " && mark !== "^")) return null;
        if (empty > 0) {
            row += String(empty);
            empty = 0;
        }
        row += mark === "v" ? piece.toLowerCase() : piece;
    }
    return empty > 0 ? row + String(empty) : row;
}

/**
 * KIF の局面図（BOD）を SFEN にする。局面図が無ければ null、あるのに読めなければ例外。
 *
 * 書式: `後手の持駒：〜`、9 段の `|…|一`〜`|…|九`、`先手の持駒：〜`、後手から指すなら `後手番`。
 * 駒落ちの `上手`（後手）・`下手`（先手）の書き方も読む。`手数＝N` があれば次の手を N+1 手目とする。
 */
function parseBodPosition(lines: readonly string[]): { sfen: string; nextPly?: number } | null {
    const rows: string[] = [];
    const hands: Array<{ side: string; text: string; line: string }> = [];
    let turn: "b" | "w" = "b";
    let nextPly: number | undefined;
    for (const raw of lines) {
        const line = raw.trim();
        // 指し手の区切り行か、指し手として読める最初の行で止める（指し手のあとに書かれた局面図を
        // 開始局面にしない）。筋の番号の行（`9  8  7 …`）は指し手として読めないので、ここでは止まらない。
        if (/^手数-+/.test(line) || /^[▲△☗☖]/.test(line) || parseKifLine(line, null) !== null) {
            break;
        }
        const hand = line.match(/^(先手|後手|下手|上手)の持駒[：:](.*)$/);
        if (hand) {
            hands.push({ side: hand[1], text: hand[2], line });
            continue;
        }
        if (line.startsWith("|")) {
            const row = parseBodRow(line);
            if (row === null)
                throw new Error(t("match.kifuImport.invalidDiagramRowError", { line }));
            rows.push(row);
            continue;
        }
        if (/^(後手番|上手番)$/.test(line)) turn = "w";
        const plyMatch = line.match(/^手数[＝=](\d+)/);
        if (plyMatch) nextPly = Number.parseInt(plyMatch[1], 10) + 1;
    }
    // 盤が無ければ局面図ではない（見出しに持ち駒の行だけがある KIF などは、ここでは読まない）。
    if (rows.length === 0) return null;
    if (rows.length !== 9) throw new Error(t("match.kifuImport.missingDiagramRowsError"));
    let senteHand = "";
    let goteHand = "";
    for (const hand of hands) {
        const parsed = parseBodHand(hand.text);
        if (parsed === null)
            throw new Error(t("match.kifuImport.invalidHandError", { line: hand.line }));
        if (hand.side === "先手" || hand.side === "下手") senteHand = parsed;
        else goteHand = parsed.toLowerCase();
    }
    const handsSfen = senteHand + goteHand;
    return { sfen: `${rows.join("/")} ${turn} ${handsSfen || "-"} ${nextPly ?? 1}`, nextPly };
}

/**
 * 指し手文字列が「成り」を表すか判定する
 *
 * 「成香」「成銀」等の成り駒名は駒名の先頭に「成」が付き、成りの指し手は
 * 駒名の直後（移動元座標の直前）に「成」が付くため、移動元座標を除いた
 * 末尾で判定する。「不成」も末尾が「成」になるので明示的に除外する。
 */
function detectsPromotion(moveStr: string): boolean {
    const core = moveStr.replace(/\(\d{2}\)$/, "");
    return core.endsWith("成") && !core.endsWith("不成");
}

const KIF_MOVE_LINE =
    /^(?:[0-9０-９]+(?:\s+(?![0-9０-９](?:\s|$))|[.．]\s*)\S|[▲△☗☖]|[１２３４５６７８９1-9][一二三四五六七八九]|同)/;
const KIF_VARIATION_PREFIX = /^変化[:：]/;
const KIF_VARIATION_HEADER = /^変化[:：]\s*(\d+)\s*手$/;
const KIF_MOVE_PREFIX = /^(?:\d+\s+)?(?:[▲△☗☖]\s*)?/;
const KIF_MOVE_TIME = /[(（]\s*\d+:\d+\s*\/\s*[\d:]+\s*[)）]$/;
const KIF_END_NOTATION =
    /^(?:投了|中断|千日手|持将棋|反則(?:勝ち|負け)?|切れ負け|時間切れ(?:負け)?|入玉(?:宣言)?(?:勝ち)?|不戦[勝敗]|詰み|不詰)$/;
const KIF_PIECE_AND_DIRECTION =
    /^(?:成[香桂銀]|[歩香桂銀金角飛玉王と杏圭全馬龍竜])(?:[左右][上引寄行]|[左右直上引寄行])?$/;

function stripKifMoveDecoration(line: string): string {
    return line
        .replace(KIF_MOVE_PREFIX, "")
        .replace(/\+$/, "")
        .trimEnd()
        .replace(KIF_MOVE_TIME, "")
        .trimEnd()
        .replace(/\+$/, "")
        .trimEnd();
}

export const KIF_SUMMARY =
    /^まで(\d+)手で(?:(?:(時間切れ|連続王手の千日手|切断)により)?(先手|後手|下手|上手)の(勝ち|反則負け)|(千日手|持将棋|中断))$/;

export function kifStartPly(startSfen: string): number {
    // SFEN の手数欄は次に指す手の番号。
    const nextMoveNumber = Number(startSfen.trim().split(/\s+/)[3] ?? 1);
    return Number.isSafeInteger(nextMoveNumber) && nextMoveNumber > 0 ? nextMoveNumber - 1 : 0;
}

export function numberedKifEnding(line: string, ply: number): string | undefined {
    const number = /^(\d+)\s+/.exec(line);
    if (!number || Number(number[1]) !== ply) return undefined;
    const move = stripKifMoveDecoration(line);
    return KIF_END_NOTATION.test(move) ? move : undefined;
}

/**
 * 1行のKIF指し手をパースしてUSI形式に変換
 *
 * 対応フォーマット:
 * - "1 ７六歩(77)" - 手数付き
 * - "▲７六歩(77)" - 先手マーク付き
 * - "△３四歩(33)" - 後手マーク付き
 * - "７六歩(77)" - マークなし
 * - "同　歩(66)" - 「同」表記
 * - "５五角打" - 駒打ち
 * - "２二角成(88)" - 成り
 * - "２三銀不成(34)" - 不成
 * - "   1 ７六歩(77)   ( 0:05/00:00:05)" - 消費時間付き
 *
 * @param line KIF形式の1行
 * @param prevTo 直前の移動先（「同」表記解決用）
 * @returns ParsedMoveLine または null
 */
function parseKifLine(
    line: string,
    prevTo: Square | null,
    strictMoves = false,
): ParsedMoveLine | null {
    // 空行やコメント行をスキップ
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("*")) {
        return null;
    }

    // ヘッダー行をスキップ
    if (
        trimmed.startsWith("手数") ||
        trimmed.startsWith("開始") ||
        trimmed.startsWith("終了") ||
        trimmed.startsWith("手合") ||
        trimmed.startsWith("先手") ||
        trimmed.startsWith("後手") ||
        trimmed.startsWith("場所") ||
        trimmed.startsWith("持ち時間") ||
        trimmed.startsWith("表題") ||
        trimmed.startsWith("棋戦") ||
        trimmed.includes("version=") ||
        trimmed.includes("encoding=")
    ) {
        return null;
    }

    const moveStr = stripKifMoveDecoration(trimmed).replace(/\s{2,}/g, " ");
    if (!moveStr || KIF_END_NOTATION.test(moveStr)) return null;

    const elapsedMs = parseTimeNotation(trimmed);

    // パス（変則ルールの手。書き出し側の「パス」と対）。移動先が無いので、次の「同」は、
    // パスの前の手の移動先を指すものとして読む。
    if (moveStr === "パス") {
        return { usiMove: "pass", toSquare: prevTo, elapsedMs };
    }

    // ============================================================
    // 駒打ちのパース: "５五角打"
    // 駒名を明示的に列挙して早期にエラー検出
    // ============================================================
    const dropMatch = moveStr.match(
        /^([１２３４５６７８９1-9])([一二三四五六七八九])(歩|香|桂|銀|金|角|飛)打$/,
    );
    if (dropMatch) {
        const [, fileChar, rankChar, pieceName] = dropMatch;
        const to = kanjiToUsi(fileChar, rankChar);
        const piece = PIECE_NAME_TO_USI[pieceName];

        if (to && piece) {
            return { usiMove: `${piece}*${to}`, toSquare: to, elapsedMs };
        }
        return null;
    }

    // ============================================================
    // 「同」表記のパース: "同　歩(66)" or "同歩(66)"
    // ============================================================
    const sameMatch = moveStr.match(/^同[　\s]*(.+?)(?:不成|成)?\s*\((\d{2})\)$/);
    if (sameMatch && prevTo) {
        const [, piece, fromDigits] = sameMatch;
        const promotes = detectsPromotion(moveStr);

        if (strictMoves && !KIF_PIECE_AND_DIRECTION.test(piece)) return null;

        const from = digitsToUsi(fromDigits);
        if (!from) return null;

        const usiMove = promotes ? `${from}${prevTo}+` : `${from}${prevTo}`;
        return { usiMove, toSquare: prevTo, elapsedMs };
    }

    // ============================================================
    // 通常移動のパース: "７六歩(77)" or "２二角成(88)"
    // ============================================================
    const normalMatch = moveStr.match(
        /^([１２３４５６７８９1-9])([一二三四五六七八九])(.+?)(?:不成|成)?\s*\((\d{2})\)$/,
    );
    if (normalMatch) {
        const [, fileChar, rankChar, piece, fromDigits] = normalMatch;
        const promotes = detectsPromotion(moveStr);

        const to = kanjiToUsi(fileChar, rankChar);
        if (!to) return null;

        if (strictMoves && !KIF_PIECE_AND_DIRECTION.test(piece)) return null;

        const from = digitsToUsi(fromDigits);
        if (!from) return null;

        const usiMove = promotes ? `${from}${to}+` : `${from}${to}`;
        return { usiMove, toSquare: to, elapsedMs };
    }

    return null;
}

/**
 * KIF形式の棋譜全体をパースしてUSI形式の指し手配列に変換
 *
 * 消費時間と評価値コメントもパースして返す。
 * 評価値コメントは直前の指し手に紐付けられる。
 *
 * @param kifText KIF形式の棋譜テキスト
 * @returns パース結果
 */
export function parseKif(
    kifText: string,
    {
        strictMoves = false,
        strictMoveNumbers = false,
        enforceStudyLimits = false,
    }: {
        strictMoves?: boolean;
        strictMoveNumbers?: boolean;
        enforceStudyLimits?: boolean;
    } = {},
): KifParseResult {
    if (!kifText?.trim()) {
        return {
            success: false,
            moves: [],
            moveData: [],
            startSfen: undefined,
            error: t("match.kifuImport.emptyInputError"),
        };
    }

    const lines = kifText.split(/\r?\n/);
    const moveData: KifMoveData[] = [];
    const variations: KifVariation[] = [];
    const rootComments: string[] = [];
    const parsedMoves: ParsedKifMove[] = [];
    const latestMoveByNumber = new Map<number, ParsedKifMove>();
    const hasVariations = lines.some((line) => KIF_VARIATION_PREFIX.test(line.trim()));
    const strict = strictMoves || hasVariations;
    let section = moveData;
    let parentMoveIndex = -1;
    let lastInSection: ParsedKifMove | undefined;
    // 局面図があれば、それが開始局面（「手合割」より優先する。局面図のある KIF の手合割は飾り）。
    let bod: ReturnType<typeof parseBodPosition>;
    try {
        bod = parseBodPosition(lines);
    } catch (error) {
        return {
            success: false,
            moves: [],
            moveData: [],
            error: t("match.kifuImport.parseDiagramError", {
                error: error instanceof Error ? error.message : String(error),
            }),
        };
    }
    let nextMoveNumber = strictMoveNumbers && bod ? (bod.nextPly ?? 1) : undefined;
    let startSfen = bod?.sfen;
    let handicapSfen: string | undefined;

    let unreadableMove: string | undefined;
    for (const line of lines) {
        const trimmed = line.trim();
        const isStartSfenHeader = KIF_START_SFEN_HEADER.test(trimmed);
        if (
            strictMoveNumbers &&
            parsedMoves.length > 0 &&
            (isStartSfenHeader || KIF_HANDICAP_HEADER.test(trimmed))
        ) {
            return {
                success: false,
                moves: [],
                moveData: [],
                error: t("match.kifuImport.lateStartPositionError", { line: trimmed }),
            };
        }
        const startSfenFromLine = parseStartSfenLine(trimmed);
        const useExplicitStart = strictMoveNumbers && bod === null && isStartSfenHeader;
        if (startSfenFromLine && (!startSfen || useExplicitStart)) {
            startSfen = startSfenFromLine;
            if (useExplicitStart) {
                nextMoveNumber = Number(startSfen.split(/\s+/)[3] ?? 1);
            }
            continue;
        }
        if (!startSfen && !handicapSfen && moveData.length === 0) {
            handicapSfen = namedKifHandicapSfen(trimmed);
        }

        if (KIF_VARIATION_PREFIX.test(trimmed)) {
            const variation = trimmed.match(KIF_VARIATION_HEADER);
            const variationNumber = Number(variation?.[1]);
            if (!Number.isSafeInteger(variationNumber) || variationNumber < 1) {
                return {
                    success: false,
                    moves: [],
                    moveData: [],
                    error: t("match.kifuImport.invalidVariationPlyError", { line: trimmed }),
                };
            }
            // 同じ手数を持つ最後の系列から、対象の手と同じ親を引き継ぐ。
            const sibling = latestMoveByNumber.get(variationNumber);
            if (!sibling) {
                return {
                    success: false,
                    moves: [],
                    moveData: [],
                    error: t("match.kifuImport.variationOriginNotFoundError", { line: trimmed }),
                };
            }
            nextMoveNumber = variationNumber;
            parentMoveIndex = sibling.parentMoveIndex;
            section = [];
            variations.push({ parentMoveIndex, moveData: section });
            lastInSection = undefined;
            continue;
        }

        if (trimmed.startsWith("*")) {
            const plainComment = !trimmed.startsWith("**") && !trimmed.startsWith("*#");
            const raw = line.trimStart().slice(1);
            const comment = raw.startsWith(" ") && needsKifCommentEscape(raw) ? raw.slice(1) : raw;
            if (!lastInSection) {
                if (plainComment && parsedMoves.length === 0 && !parseEvalComment(line)) {
                    rootComments.push(comment);
                }
                continue;
            }
            const data = lastInSection.data;
            const search = parseSearchComment(line);
            const evaluation = search ?? parseEvalComment(line);
            if (evaluation) {
                if (evaluation.evalCp !== undefined) data.evalCp = evaluation.evalCp;
                if (evaluation.evalMate !== undefined) data.evalMate = evaluation.evalMate;
                if (evaluation.depth !== undefined) data.depth = evaluation.depth;
                if (search?.pvText !== undefined) lastInSection.pvText = search.pvText;
                // ShogiHome は詰みを見つけた後も前の評価値を併記する。
                if (data.evalMate !== undefined) delete data.evalCp;
            } else if (plainComment) {
                data.comment = data.comment === undefined ? comment : `${data.comment}\n${comment}`;
            }
            continue;
        }

        const prevTo = parsedMoves[parentMoveIndex]?.toSquare ?? null;
        const result = parseKifLine(line, prevTo, strict);
        const looksLikeMove = !result && KIF_MOVE_LINE.test(trimmed);
        const isEnding = looksLikeMove && KIF_END_NOTATION.test(stripKifMoveDecoration(trimmed));
        if (result || (strictMoveNumbers && isEnding)) {
            if (strictMoveNumbers) nextMoveNumber ??= 1;
            const explicitNumber = trimmed.match(/^(\d+)\s+/);
            const moveNumber = explicitNumber ? Number(explicitNumber[1]) : (nextMoveNumber ?? 1);
            if (
                (strictMoveNumbers || hasVariations) &&
                (!Number.isSafeInteger(moveNumber) ||
                    moveNumber < 1 ||
                    (nextMoveNumber !== undefined && moveNumber !== nextMoveNumber))
            ) {
                return {
                    success: false,
                    moves: [],
                    moveData: [],
                    error:
                        unreadableMove && strictMoveNumbers
                            ? t("match.kifuImport.unreadableMoveError", {
                                  move: String(unreadableMove),
                              })
                            : t("match.kifuImport.nonconsecutivePlyError", { line: trimmed }),
                };
            }
            if (!result) {
                if (hasVariations) lastInSection = undefined;
                continue;
            }
            const data = { usiMove: result.usiMove, elapsedMs: result.elapsedMs };
            lastInSection = { data, parentMoveIndex, toSquare: result.toSquare };
            parentMoveIndex = parsedMoves.length;
            parsedMoves.push(lastInSection);
            latestMoveByNumber.set(moveNumber, lastInSection);
            section.push(data);
            nextMoveNumber = moveNumber + 1;
        } else if (looksLikeMove) {
            if (isEnding) {
                if (hasVariations) lastInSection = undefined;
            } else {
                unreadableMove ??= trimmed;
            }
        }
    }

    if (unreadableMove && (strict || (bod !== null && moveData.length === 0))) {
        return {
            success: false,
            moves: [],
            moveData: [],
            error: t("match.kifuImport.unreadableMoveError", { move: String(unreadableMove) }),
        };
    }

    startSfen ??= handicapSfen;
    const studyIndexes = enforceStudyLimits ? indexStudyKifMoves(parsedMoves) : undefined;
    resolvePvTexts(startSfen, parsedMoves, studyIndexes);
    const moves = moveData.map((data) => data.usiMove);

    if (moves.length === 0 && bod === null) {
        return {
            success: false,
            moves: [],
            moveData: [],
            startSfen,
            ...(rootComments.length > 0 ? { rootComment: rootComments.join("\n") } : {}),
            error: t("match.kifuImport.noReadableMovesError"),
        };
    }

    return {
        success: true,
        moves,
        moveData,
        startSfen,
        ...(variations.length > 0 ? { variations } : {}),
        ...(rootComments.length > 0 ? { rootComment: rootComments.join("\n") } : {}),
    };
}

/**
 * SFEN文字列をパースして開始局面と指し手に分離
 *
 * 対応フォーマット:
 * - "startpos" - 平手初期局面
 * - "startpos moves 7g7f 3c3d" - 平手初期局面 + 指し手
 * - "lnsgkgsnl/..." - SFEN局面のみ
 * - "lnsgkgsnl/... moves 7g7f" - SFEN局面 + 指し手
 * - "sfen lnsgkgsnl/..." - "sfen"キーワード付き
 * - "position startpos moves 7g7f" - "position"キーワード付き
 *
 * @param sfenText SFEN文字列
 * @returns { sfen: 開始局面SFEN, moves: 指し手配列 }
 */
export function parseSfen(sfenText: string): {
    sfen: string;
    moves: string[];
} {
    const trimmed = sfenText.trim();

    if (!trimmed) {
        return { sfen: "", moves: [] };
    }

    // "position" キーワードを除去
    let text = trimmed.replace(/^position\s+/i, "");

    // "sfen" キーワードを除去
    text = text.replace(/^sfen\s+/i, "");

    // "moves" で分割
    const movesIndex = text.indexOf(" moves ");
    if (movesIndex >= 0) {
        const sfenPart = text.slice(0, movesIndex).trim();
        const movesPart = text.slice(movesIndex + 7).trim();
        const moves = movesPart.split(/\s+/).filter((m) => m.length > 0);

        // startpos を標準SFENに変換
        const sfen =
            sfenPart === "startpos"
                ? "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1"
                : sfenPart;

        return { sfen, moves };
    }

    // moves がない場合
    if (text === "startpos") {
        return {
            sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            moves: [],
        };
    }

    // SFEN局面のみ（moves なし）
    // ただし、スペース区切りの指し手だけが入力された場合を考慮
    // SFENは通常 "/" を含むので、それで判定
    if (text.includes("/")) {
        return { sfen: text, moves: [] };
    }

    // 指し手のみの場合（SFENを含まない）
    const possibleMoves = text.split(/\s+/).filter((m) => m.length > 0);
    // USI形式の指し手かどうかを簡易チェック
    const looksLikeMoves = possibleMoves.every(
        (m) =>
            /^[1-9][a-i][1-9][a-i]\+?$/.test(m) ||
            /^[PLNSGBRK]\*[1-9][a-i]$/.test(m) ||
            m.toLowerCase() === "pass",
    );

    if (looksLikeMoves && possibleMoves.length > 0) {
        return {
            sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            moves: possibleMoves,
        };
    }

    // SFENとして解釈
    return { sfen: text, moves: [] };
}

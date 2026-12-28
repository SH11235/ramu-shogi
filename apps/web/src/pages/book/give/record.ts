import {
    applyCsaMoveStrict,
    CsaParseError,
    createInitialPositionState,
    formatCsaMove,
    isKingInCheck,
    normalizeStudyStartSfen,
    type PositionState,
    parseCsaGameRecord,
    parseKifPv,
    parseStudySfen,
    positionToBookKey,
} from "@shogi/app-core";
import type { BookLine } from "@shogi/book-client";
import {
    sidesWithoutKing,
    validateEditedPosition,
} from "@shogi/ui/components/shogi-match/utils/boardUtils";
import { parseKif } from "@shogi/ui/components/shogi-match/utils/kifParser";
import { detectKifuTextFormat } from "@shogi/ui/components/shogi-match/utils/kifuImport";
import { walkLine } from "../positions";
import { type CutMove, isStartPly, plyForTurn } from "../view";
import { cutCsaMove, cutKifMove } from "./cutMove";

/** 渡された棋譜か局面。手が無ければ局面 1 つ。 */
export interface GivenRecord {
    line: BookLine;
    /** 先手・後手の名前。どちらも書かれていなければ null。 */
    names: [string, string] | null;
    /** 読めないか指せないので、その手前で止めた手。 */
    cut: CutMove | null;
    /** 開く局面の手数。無ければ、定跡に候補手がある最後の局面。 */
    ply?: number;
}

interface Draft {
    start: PositionState;
    moves: string[];
    cut: CutMove | null;
    names?: [string, string] | null;
}

/** `kifParser` が持たない駒落ち。落とす駒の並びが 1 つに決まっているものだけ。 */
const HANDICAPS: Record<string, string> = {
    香落ち: "lnsgkgsn1/1r5b1",
    右香落ち: "1nsgkgsnl/1r5b1",
    飛香落ち: "lnsgkgsn1/7b1",
    四枚落ち: "1nsgkgsn1/9",
    六枚落ち: "2sgkgs2/9",
    八枚落ち: "3gkg3/9",
    十枚落ち: "4k4/9",
};
const HANDICAP_REST = "ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";

const KIF_MARK = "▲△☗☖▼▽";
const KIF_MOVE =
    "(?:[1-9][1-9一二三四五六七八九]|同)\\s*(?:成[銀桂香]|[玉王飛龍竜角馬金銀全桂圭香杏歩と])[左直右]?[引寄上行]?(?:不成|成|打)?(?:\\([1-9][1-9]\\))?";
const MOVE_AT_START = new RegExp(`^${KIF_MOVE}`);
const MOVES_ONLY = new RegExp(`^(?:${KIF_MOVE}\\s*)+$`);
const EACH_MOVE = new RegExp(KIF_MOVE, "g");
const EACH_MARKED = new RegExp(`([${KIF_MARK}])\\s*([^${KIF_MARK}]*)`, "g");
/** 筋の番号の行 (`9 8 7 …`) を手数と読み違えない。 */
const NUMBERED_LINE = /^(\d+)(?:\s+(?!\d(?:\s|$))|[.:]\s*)(\S.*)$/;
const LOOKS_LIKE_MOVE = /^(?:[1-9][1-9一二三四五六七八九]|同|パス)/;
/** 手の書かれていない行。`手数=24 ☖4二玉 まで` のように、手に見えるものも含む。 */
const KIF_HEADER =
    /^(?:[*#&|+]|手数|(?:手合割|開始局面|開始日時|終了日時|先手|後手|上手|下手|棋戦|表題|場所|持ち時間|戦型|備考|(?:先手|後手|上手|下手)の持駒)\s*:)/;
const NEXT_GAME = /^(?:手合割|開始日時)\s*:|^手数-/;

/** 全角の英数字・記号を半角にし、見えない字を除く。行は残す。 */
const normalize = (text: string) =>
    text
        .replace(/[\p{Cf}\p{Variation_Selector}]/gu, "")
        .normalize("NFKC")
        .replace(/\r\n?/g, "\n");

/** 指せる手だけを進める。指せない手の手前で止まる。 */
function playUsi(start: PositionState, moves: readonly string[]) {
    const played: string[] = [];
    let position = start;
    for (const move of moves) {
        try {
            const csa = formatCsaMove(move, position.board, position.turn);
            const { nextState } = applyCsaMoveStrict(csa, position);
            position = nextState;
        } catch {
            break;
        }
        played.push(move);
    }
    return played;
}

/** 指せる手だけの `moves` を、最後まで指した局面。 */
const endOf = (start: PositionState, moves: string[]) =>
    walkLine(lineOf(start, moves)).at(-1)?.position ?? start;

function readCsa(text: string): Draft | null {
    // 1 行に手が並ぶものは、指せない手の手前の手まで捨てないように 1 手ずつの行にする。
    let lines = text.replace(/,(?=[+-]\d{4}[A-Z]{2})/g, "\n").split("\n");
    let cutLine: string | null = null;
    for (;;) {
        try {
            const record = parseCsaGameRecord(lines.join("\n"));
            const { senteName, goteName } = record;
            const placed = lines.some((line) => /^P[I1-9+-]/.test(line));
            if (!placed && record.moves.length === 0) return null;
            const start = parseStudySfen(normalizeStudyStartSfen(record.startSfen));
            const { moves } = record;
            return {
                start,
                moves,
                names: senteName || goteName ? [senteName ?? "", goteName ?? ""] : null,
                cut: cutLine === null ? null : cutCsaMove(endOf(start, moves), cutLine),
            };
        } catch (error) {
            const issue = error instanceof CsaParseError ? error.issue : null;
            if (cutLine !== null || issue?.code !== "illegalMove" || !issue.line) return null;
            cutLine = lines[issue.line - 1];
            lines = lines.slice(0, issue.line - 1);
        }
    }
}

interface WrittenMove {
    turn: PositionState["turn"] | null;
    /** 手として読めない書き方なら null。 */
    text: string | null;
    /** 書かれていた字。手が抜けているか、手に見えなければ空。 */
    written: string;
}

/** 手の名前にできない手を見せるときの、字数の上限。1 手はこれに収まる。 */
const WRITTEN_MAX = 12;
/** 消費時間の手前までの、1 手の字。 */
const writtenMove = (text: string) => text.trim().split(/\s/)[0].slice(0, WRITTEN_MAX);
/** 手の抜けた所。 */
const MISSING: WrittenMove = { turn: null, text: null, written: "" };

const written = (text: string, mark?: string): WrittenMove | "notMove" => {
    const move = MOVE_AT_START.exec(text)?.[0];
    if (!move && !LOOKS_LIKE_MOVE.test(text)) return "notMove";
    const turn = mark ? ("▲☗▼".includes(mark) ? "sente" : "gote") : null;
    return { turn, text: move ?? null, written: move ?? writtenMove(text) };
};

/** 1 行に書かれた手。KIF は手数と 1 手、KI2 は印の付いた手がいくつも並ぶ。 */
function movesIn(line: string): { ply: number | null; moves: (WrittenMove | "notMove")[] } {
    const marked = [...line.matchAll(EACH_MARKED)].map(([, mark, text]) => written(text, mark));
    const numbered = NUMBERED_LINE.exec(line);
    if (numbered && marked.length <= 1) {
        return { ply: Number(numbered[1]), moves: marked.length ? marked : [written(numbered[2])] };
    }
    const plain = MOVES_ONLY.test(line) ? (line.match(EACH_MOVE) ?? []) : [];
    return { ply: null, moves: marked.length ? marked : plain.map((text) => written(text)) };
}

/** 手が始まった後で、本譜の終わりを示す行。 */
const isEnd = (line: string) =>
    /^変化\s*:/.test(line) || NEXT_GAME.test(line) || /^まで\d+手/.test(line);

/**
 * 手に見えない書き方の後に、本譜の手が続くか。続けば、それは終局でなく読めない手。
 * 終局の言葉はソフトごとに違うので、言葉では見分けない。`ply` は、その行に書かれた手数。
 */
function continues(lines: readonly string[], ply: number | null): boolean {
    for (const line of lines) {
        if (isEnd(line)) return false;
        if (KIF_HEADER.test(line)) continue;
        const next = movesIn(line);
        if (next.ply !== null) return ply !== null && next.ply === ply + 1;
        if (ply === null && next.moves.some((move) => move !== "notMove")) return true;
    }
    return false;
}

/** 本譜の手を書かれた順に取り出す。変化・終局・次の棋譜の手前で終わる。 */
function mainLine(lines: readonly string[]) {
    const moves: WrittenMove[] = [];
    let first = lines.length;
    let last = 0;
    for (const [index, line] of lines.entries()) {
        const started = moves.length > 0;
        if (started ? isEnd(line) : /^変化\s*:/.test(line)) break;
        if (KIF_HEADER.test(line)) continue;
        const { ply, moves: found } = movesIn(line);
        if (started && ply !== null && ply !== last + 1) {
            // 手数が 1 に戻れば次の棋譜。飛んでいれば、間の手が抜けている。
            if (ply !== 1) moves.push(MISSING);
            break;
        }
        const end = started ? found.indexOf("notMove") : -1;
        const read = end >= 0 ? found.slice(0, end) : found;
        moves.push(...read.filter((move) => move !== "notMove"));
        if (end >= 0) {
            const inLine = found.slice(end + 1).some((move) => move !== "notMove");
            if (inLine || continues(lines.slice(index + 1), ply)) {
                moves.push(MISSING);
            }
            break;
        }
        if (!started && moves.length > 0) first = index;
        if (ply !== null) last = ply;
    }
    return { header: lines.slice(0, first), moves };
}

const headerValue = (header: readonly string[], name: string) => {
    const pattern = new RegExp(`^(?:${name})\\s*:\\s*(.*)$`);
    return header.flatMap((line) => pattern.exec(line)?.[1].trim() || [])[0];
};

/** 対局ソフトは、名前の無い対局者の欄に手番を書く。 */
const NO_NAME = /^(?:先手|後手|上手|下手)$/;

const playerName = (header: readonly string[], side: string) => {
    const name = headerValue(header, side) ?? "";
    return NO_NAME.test(name) ? "" : name;
};

function kifStart(header: readonly string[]): PositionState | null {
    const parsed = parseKif(header.join("\n"));
    const handicap = headerValue(header, "手合割");
    const sfen =
        parsed.startSfen ??
        (handicap && HANDICAPS[handicap] && `${HANDICAPS[handicap]}/${HANDICAP_REST}`);
    if (sfen) return parseStudySfen(normalizeStudyStartSfen(sfen));
    // 開始局面が書いてあるのに読めないものを、平手として読まない。
    const known = !handicap && !header.some((line) => /^\||^開始局面\s*:/.test(line));
    return known ? createInitialPositionState() : null;
}

function readKif(text: string): Draft | null {
    const lines = text.split("\n").map((line) => line.trim());
    const { header, moves: found } = mainLine(lines);
    const start = kifStart(header);
    if (!start) return null;
    const placed = header.some((line) => /^\||^(?:開始局面|手合割)\s*:/.test(line));
    if (found.length === 0 && !placed) return null;

    const second = start.turn === "sente" ? "gote" : "sente";
    const wrong = found.findIndex(({ turn, text }, index) => {
        const expected = index % 2 === 0 ? start.turn : second;
        return text === null || (turn !== null && turn !== expected);
    });
    const readable = wrong < 0 ? found : found.slice(0, wrong);
    const moves = parseKifPv(start, readable.map(({ text }) => `▲${text}`).join(""), null);
    const sente = playerName(header, "先手|下手");
    const gote = playerName(header, "後手|上手");
    return {
        start,
        moves,
        names: sente || gote ? [sente, gote] : null,
        cut:
            moves.length === found.length
                ? null
                : readable.length === moves.length
                  ? { usi: null, written: found[moves.length].written }
                  : cutKifMove(
                        endOf(start, moves),
                        readable[moves.length].text ?? "",
                        moves.at(-1),
                    ),
    };
}

// 1 段は 9 升で、成駒が 2 字。長さを限らないと、区切りの無い長い字の並びを読むのに時間がかかる。
// 段が 9 つより多いものは、端の段を落として読まないように、当てはめない。
const SFEN_BOARD = /(?<![1-9+a-z/])[1-9+a-z]{1,18}(?:\/[1-9+a-z]{1,18}){8}(?![1-9+a-z/])/i;
const SFEN = new RegExp(`(${SFEN_BOARD.source}) ([bw]) (-|[0-9a-z]{1,40})(?: (\\d+))?`, "i");
/** 盤だけを書いた SFEN。手番まではあってもよいが、その先を読めないものは、盤だけにして読まない。 */
const BOARD_ONLY = new RegExp(
    `(${SFEN_BOARD.source})(?! +(?![bw](?: -)?(?: \\d+)? *(?:$|[^ -~]))[!-~])`,
    "i",
);
const USI_MOVE = "(?:[1-9][a-i][1-9][a-i]\\+?|[PLNSGBR]\\*[1-9][a-i])";
const NEXT_USI_MOVE = new RegExp(`[\\s\\p{P}]*(${USI_MOVE})(?![0-9a-z*+])`, "uy");
/** 手に見えるのに読めないもの。手の後ろに続く文は、これに当たらない。 */
const BROKEN_USI_MOVE = /^[\s\p{P}]*((?=[a-z*+]*\d)[0-9a-z*+]{4,5})(?![0-9a-z*+])/iu;
/** 手だけのものは、リンクの中からは読まない。リンクに書いてある始まりの局面が、読めないまま平手になる。 */
const USI_START = new RegExp(
    `startpos|${SFEN.source}|(?<![0-9a-z*+/])${USI_MOVE}(?![0-9a-z])(?<!https?://[!-~]*)`,
    "i",
);

function readUsi(text: string): Draft | null {
    const flat = text.replace(/\s+/g, " ");
    const match = USI_START.exec(flat);
    if (!match) return null;
    const [head] = match;
    const sfen = SFEN.exec(head)?.[0];
    const isMove = !sfen && !/^startpos$/i.test(head);
    const rest = flat
        .slice(match.index + (isMove ? 0 : head.length))
        .replace(/^\s*moves(?=\s|$)/i, "");
    const found: string[] = [];
    let end = 0;
    for (;;) {
        NEXT_USI_MOVE.lastIndex = end;
        const next = NEXT_USI_MOVE.exec(rest);
        if (!next) break;
        found.push(next[1]);
        end = NEXT_USI_MOVE.lastIndex;
    }
    const start = sfen ? parseStudySfen(sfen) : createInitialPositionState();
    const moves = playUsi(start, found);
    if (isMove && moves.length === 0) return null;
    const illegal = found.at(moves.length);
    if (illegal) return { start, moves, cut: { usi: illegal } };
    const broken = found.length > 0 && BROKEN_USI_MOVE.exec(rest.slice(end))?.[1];
    return { start, moves, cut: broken ? { usi: null, written: broken } : null };
}

/** 玉が 1 枚ずつあり、駒が足りすぎず、手番の側が玉を取れる局面でないか。 */
export function isPlayable(position: PositionState): boolean {
    const waiting = position.turn === "sente" ? "gote" : "sente";
    return (
        sidesWithoutKing(position).length === 0 &&
        validateEditedPosition(position) === null &&
        !isKingInCheck({ ...position, turn: waiting })
    );
}

export function lineOf(start: PositionState, moves: string[]): BookLine {
    // 手数が読めない局面は、1 手目とみなす。
    const written = (start.ply ?? 1) - 1;
    const recorded = isStartPly(written) ? written : 0;
    return {
        start: positionToBookKey(start),
        startPly: moves.length > 0 ? recorded : plyForTurn(recorded, start.turn),
        moves,
    };
}

/** 書き方ごとの読み方で読めたもの。手が書いてあるのに 1 手も読めないものは除く。 */
function* readDrafts(text: string): Generator<Draft> {
    const format = detectKifuTextFormat(text);
    const readers = [
        ...(format === "csa" ? [readCsa] : []),
        ...(format === "kif" ? [readKif] : []),
        readUsi,
    ];
    for (const read of readers) {
        let draft: Draft | null;
        try {
            draft = read(text);
        } catch {
            continue;
        }
        if (draft && !(draft.cut && draft.moves.length === 0)) yield draft;
    }
}

/**
 * 棋譜 (KIF・KI2・CSA・USI の手順) か局面 (SFEN・局面図) を読む。前後の余計な字は捨てる。
 * 変化は捨てて本譜だけ、いくつも並んでいれば最初の 1 つだけ。どれとしても読めなければ null。
 */
export function readRecord(source: string): GivenRecord | null {
    for (const { start, moves, cut, names = null } of readDrafts(normalize(source))) {
        if (isPlayable(start)) return { line: lineOf(start, moves), names, cut };
    }
    return null;
}

/** 盤に並べる局面。 */
export interface GivenPosition {
    position: PositionState;
    /** 読めないか指せない手の手前の局面にしたときの、その手前までの棋譜。 */
    stopped: Pick<GivenRecord, "line" | "cut"> | null;
}

/**
 * 盤に並べる局面を読む。棋譜なら最後の局面。指し始めるわけではないので、玉の無い局面も、
 * SFEN の盤の部分だけでもよい。
 */
export function readPosition(source: string): GivenPosition | null {
    const text = normalize(source);
    const fits = (position: PositionState) => validateEditedPosition(position) === null;
    for (const { start, moves, cut } of readDrafts(text)) {
        if (!fits(start)) continue;
        return {
            position: moves.length > 0 ? endOf(start, moves) : start,
            stopped: cut && { line: lineOf(start, moves), cut },
        };
    }
    // 持ち駒や手が合わずに断った SFEN の、盤だけを読み直さない。
    const board = SFEN.test(text.replace(/\s+/g, " "))
        ? null
        : BOARD_ONLY.exec(text.replace(/[^\S\n]+/g, " "))?.[1];
    try {
        const position = board ? parseStudySfen(`${board} b -`) : null;
        return position && fits(position) ? { position, stopped: null } : null;
    } catch {
        return null;
    }
}

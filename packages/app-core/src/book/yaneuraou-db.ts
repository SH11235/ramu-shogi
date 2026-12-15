/**
 * やねうら王形式の定跡ファイル（`#YANEURAOU-DB2016`、拡張子 .db）を、全部を読み込まずに局面ごとに引く。
 *
 * 定跡は数十万〜数百万局面（数百 MB〜数 GB）になり、全部を読むとブラウザの時間とメモリが足りない。
 * やねうら王が書き出すファイルは `sfen` の行が文字列の順に並ぶので、その並びを使って二分探索し、
 * 1 局面ごとに数 KB ずつだけ読む。
 */

import { normalizeBookKey } from "./book";

export interface YaneuraOuBookMove {
    /** USI の指し手。 */
    usi: string;
    /** 指した側から見た評価値。書かれていなければ null。 */
    value: number | null;
    /** 読みの深さ。書かれていなければ null。 */
    depth: number | null;
    /** 出現頻度（採択回数）。書かれていなければ null。 */
    count: number | null;
}

export interface YaneuraOuBook {
    /** ファイルの大きさ（バイト）。 */
    size: number;
    /**
     * 局面のキー（`positionToBookKey` の形: 盤面・手番・持ち駒）の定跡手を、ファイルに書かれた順で返す。
     * 定跡に無い局面なら null。
     */
    lookup(key: string): Promise<YaneuraOuBookMove[] | null>;
}

export type YaneuraOuBookErrorCode = "notBook" | "unsorted" | "readFailed";

export class YaneuraOuBookError extends Error {
    constructor(readonly code: YaneuraOuBookErrorCode) {
        super(code);
        this.name = "YaneuraOuBookError";
    }
}

const USI_MOVE = /^(?:[1-9][a-i][1-9][a-i]\+?|[RBGSNLP]\*[1-9][a-i])$/;
const HEADER = "#YANEURAOU-DB2016";
/** 並びを確かめるために見る `sfen` の行の数。 */
const ORDER_SAMPLES = 64;

/**
 * 1 行の長さの上限。局面の行・手の行はこれより短いので、これを超える行は局面の行なら壊れた行とし、
 * 手の行としては読まない（長いコメントの全体は持たない）。
 */
const LINE_HEAD = 256;

interface SfenLine {
    /** 行の先頭のバイト位置。 */
    start: number;
    /** 行の次（改行の後）のバイト位置。 */
    end: number;
    key: string;
    /** 盤面・手番・持ち駒・手数が局面として読めるか。 */
    valid: boolean;
}

// 1 バイトを 1 文字に読む (windows-1252 はどのバイトも 1 文字になる)。コメントに日本語があっても、
// 文字の位置をそのままバイトの位置として使える。定跡の行は ASCII だけなので、読み取る中身は変わらない。
const decoder = new TextDecoder("windows-1252");
const UTF8_BOM = "\u00EF\u00BB\u00BF";

/**
 * 局面の行か。「sfen」の後ろが英数字でなければ、区切りや手数が壊れていても局面の行として扱い、
 * 探す側と手を読む側で境目の判定をそろえる（壊れた行は valid でなくなり、定跡として読めないとする）。
 */
const isSfenLine = (line: string): boolean => /^[ \t]*sfen(?![0-9A-Za-z_])/.test(line);

/** 局面の行 (`sfen <盤面> <手番> <持ち駒> [<手数>]`) から、手数を除いたキーを取り出す。 */
function parseSfenLine(line: string): { key: string; valid: boolean } {
    // 区切りは空白とタブだけを認める（0xA0 などで区切った行は、局面の行だが壊れているとする）。
    const fields = line.trim().split(/[ \t]+/);
    const key = fields.slice(1, 4).join(" ");
    let valid =
        fields[0] === "sfen" &&
        (fields.length === 4 || (fields.length === 5 && /^\d+$/.test(fields[4])));
    // 並びと引くときの比べ方は元の文字列で行うので、正規の表記（持ち駒の順など）と一致する行だけを認める。
    if (valid) {
        try {
            valid = normalizeBookKey(key) === key;
        } catch {
            valid = false;
        }
    }
    return { key, valid };
}

function integerOrNull(field: string | undefined): number | null {
    if (field === undefined || !/^-?\d+$/.test(field)) return null;
    const value = Number(field);
    return Number.isSafeInteger(value) ? value : null;
}

function parseMoveLine(line: string): YaneuraOuBookMove | null {
    const fields = line.trim().split(/\s+/);
    if (!USI_MOVE.test(fields[0] ?? "")) return null;
    return {
        usi: fields[0],
        value: integerOrNull(fields[2]),
        depth: integerOrNull(fields[3]),
        count: integerOrNull(fields[4]),
    };
}

/** 盤面の 1 段を、駒（成りの「+」を含む）と空きマスの数に分ける。 */
const rowTokens = (row: string): string[] => row.match(/\+?[A-Za-z]|\d/g) ?? [];
const swapCase = (text: string): string =>
    text.replace(/[A-Za-z]/g, (char) =>
        char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase(),
    );

/** 先後を反転した局面のキー（盤を 180 度回して先手と後手の駒を入れ替え、手番と持ち駒も入れ替える）。 */
function flippedBookKey(key: string): string {
    const [board, turn, hands] = key.split(" ");
    const flippedBoard = board
        .split("/")
        .reverse()
        .map((row) => rowTokens(row).reverse().map(swapCase).join(""))
        .join("/");
    return normalizeBookKey(
        `${flippedBoard} ${turn === "b" ? "w" : "b"} ${hands === "-" ? "-" : swapCase(hands)}`,
    );
}

/** 先後を反転した局面での同じ手（筋は 10 - 筋、段は上下を逆にする）。 */
function flippedUsiMove(move: string): string {
    const square = (file: string, rank: string) =>
        `${10 - Number(file)}${String.fromCharCode(202 - rank.charCodeAt(0))}`;
    if (move[1] === "*") return `${move.slice(0, 2)}${square(move[2], move[3])}`;
    return `${square(move[0], move[1])}${square(move[2], move[3])}${move.slice(4)}`;
}

/**
 * `blob` を開き、定跡のファイルとして読めるか（先頭の行と、`sfen` の行の並び）を確かめる。
 * `chunkBytes` は一度に読む大きさ（試験で小さくするため）。
 */
export async function openYaneuraOuBook(
    blob: Blob,
    { chunkBytes: requestedChunkBytes = 8192 }: { chunkBytes?: number } = {},
): Promise<YaneuraOuBook> {
    const chunkBytes = Number.isFinite(requestedChunkBytes)
        ? Math.max(1, Math.floor(requestedChunkBytes))
        : 8192;
    const decodeSlice = async (source: Blob, start: number, end: number): Promise<string> => {
        try {
            return decoder.decode(await source.slice(start, end).arrayBuffer());
        } catch {
            throw new YaneuraOuBookError("readFailed");
        }
    };
    // 先頭の BOM は外して、その後ろを位置 0 からのファイルとして扱う。
    const data =
        (await decodeSlice(blob, 0, UTF8_BOM.length)) === UTF8_BOM
            ? blob.slice(UTF8_BOM.length)
            : blob;
    const size = data.size;
    const read = (start: number, end: number): Promise<string> =>
        decodeSlice(data, start, Math.min(end, size));

    interface Line {
        start: number;
        end: number;
        /** 行の頭（最大 LINE_HEAD 文字、改行を含まない）。 */
        head: string;
        sfen: boolean;
        /** LINE_HEAD を超える行。 */
        long: boolean;
        /** 改行で終わっている行（ファイルが途中で切れていれば、最後の行は改行で終わらない）。 */
        complete: boolean;
    }
    /**
     * `start` から 1 行ずつ読む。改行は新しく読んだ部分だけで探し、長い行は頭だけを持って残りは捨てる。
     * `next(stopAt)` は、行が `stopAt` 以降に始まるとき、または LINE_HEAD を超える長い行が `stopAt` を
     * 越えて続くとき（次の行は `stopAt` より後ろに始まり、長い行そのものは読まない）に "beyond" を返す。
     * ファイルの末尾なら null。
     */
    const lineReader = (start: number) => {
        let base = start;
        let text = "";
        let position = start;
        let index = 0;
        const fill = async (): Promise<boolean> => {
            if (position >= size) return false;
            text += await read(position, position + chunkBytes);
            position = Math.min(size, position + chunkBytes);
            return true;
        };
        const next = async (stopAt = Number.POSITIVE_INFINITY): Promise<Line | "beyond" | null> => {
            const lineStart = base + index;
            if (lineStart >= stopAt) return "beyond";
            if (index >= text.length && !(await fill())) return null;
            let head: string | null = null;
            let long = false;
            let complete = false;
            let scanned = index;
            for (;;) {
                const newline = text.indexOf("\n", scanned);
                if (newline >= 0) {
                    if (head === null) {
                        // 長さは CRLF の CR を除いて数える（改行の違いで読み方を変えない）。
                        const crlf = newline > index && text[newline - 1] === "\r";
                        long = newline - index - (crlf ? 1 : 0) > LINE_HEAD;
                        head = text.slice(index, Math.min(newline, index + LINE_HEAD + 1));
                    }
                    index = newline + 1;
                    complete = true;
                    break;
                }
                // CRLF の CR だけが先に読めていることがあるので、1 文字の余裕をみて長い行とする。
                if (head !== null || text.length - index > LINE_HEAD + 1) {
                    // 長い行は局面の行・手の行のどちらとしても読まないので、上限を越えたら先を読まず、
                    // 頭だけを持って残りは捨てる。
                    head ??= text.slice(index, index + LINE_HEAD);
                    long = true;
                    if (base + text.length >= stopAt) return "beyond";
                    base += text.length;
                    text = "";
                    index = 0;
                }
                scanned = text.length;
                if (!(await fill())) {
                    head ??= text.slice(index);
                    index = text.length;
                    break;
                }
            }
            if (index > chunkBytes) {
                text = text.slice(index);
                base += index;
                index = 0;
            }
            const content = head.replace(/\r$/, "").slice(0, LINE_HEAD);
            // 長い行の頭が空白と「sfen」の途中だけなら、頭で切れた局面の行として扱う（壊れた行になる）。
            const sfen =
                isSfenLine(content) ||
                (long && content.length === LINE_HEAD && /^[ \t]*(?:s|sf|sfe)$/.test(content));
            return {
                start: lineStart,
                end: base + index,
                head: content,
                sfen,
                long,
                complete,
            };
        };
        return { next };
    };

    const toSfenLine = (line: Line): SfenLine => {
        const parsed = parseSfenLine(line.head);
        return {
            start: line.start,
            end: line.end,
            key: parsed.key,
            valid: parsed.valid && !line.long,
        };
    };

    /** `offset` 以降・`limit` より前に始まる最初の `sfen` の行。無ければ null。 */
    const sfenLineFrom = async (offset: number, limit = size): Promise<SfenLine | null> => {
        // `offset` の 1 バイト前から読み、そこを含む行を読み飛ばして、次の行から見る。
        const reader = lineReader(Math.max(0, offset - 1));
        if (offset > 0) {
            const partial = await reader.next(limit);
            if (partial === null || partial === "beyond") return null;
        }
        for (;;) {
            const line = await reader.next(limit);
            if (line === null || line === "beyond") return null;
            // 途中で切れたファイルの最後の局面の行は、無いものとする（ファイルごと断らない）。
            if (line.sfen) return line.complete ? toSfenLine(line) : null;
        }
    };

    const head = await read(0, Math.min(size, 4096));
    // やねうら王の読み込みと同じく、空行・「#」の行・「//」のコメント行を読み飛ばした最初の行で見分ける。
    // 読んだ範囲がそれだけなら、後の標本の検査に任せる。
    const headLines = head.split("\n");
    // 読んだ範囲の境目で切れた最後の欠けた行は見ない。
    if (size > head.length) headLines.pop();
    const firstLine = headLines
        .map((line) => line.trim())
        .find((line) => line && (line.startsWith(HEADER) || !/^(?:#|\/\/)/.test(line)));
    if (firstLine !== undefined && !firstLine.startsWith(HEADER) && !isSfenLine(firstLine))
        throw new YaneuraOuBookError("notBook");

    /** ファイルの最後の `sfen` の行。末尾から範囲を倍に広げ、その範囲を 1 つの行読み取りで読む。 */
    const lastSfenLine = async (): Promise<SfenLine | null> => {
        for (let span = chunkBytes; ; span *= 2) {
            const from = Math.max(0, size - span);
            const reader = lineReader(Math.max(0, from - 1));
            if (from > 0) await reader.next();
            let last: SfenLine | null = null;
            for (;;) {
                const line = await reader.next();
                if (line === null || line === "beyond") break;
                if (line.sfen && line.complete) last = toSfenLine(line);
            }
            if (last || from === 0) return last;
        }
    };

    // 並んでいないファイルは二分探索で引けないので、ところどころと最後の `sfen` の行の順を見て断る。
    // 局面として読めない行があれば、定跡のファイルではない。
    const samples: SfenLine[] = [];
    for (let i = 0; i < ORDER_SAMPLES; i++) {
        const previous = samples.at(-1);
        const line = await sfenLineFrom(
            Math.max(Math.floor((size * i) / ORDER_SAMPLES), previous?.end ?? 0),
        );
        // 見つからなければ、そこより後ろに局面は無い（残りの標本の位置から読み直さない）。
        if (!line) break;
        samples.push(line);
    }
    const last = await lastSfenLine();
    if (last && last.start !== samples.at(-1)?.start) samples.push(last);
    if (samples.length === 0) throw new YaneuraOuBookError("notBook");
    for (const [index, line] of samples.entries()) {
        if (!line.valid) throw new YaneuraOuBookError("notBook");
        const previous = samples[index - 1];
        if (previous && line.start > previous.start && line.key < previous.key)
            throw new YaneuraOuBookError("unsorted");
    }

    const lookupKey = async (key: string): Promise<YaneuraOuBookMove[] | null> => {
        // 同じ局面が続けて書かれていることがあるので、最初の行を探して、そこから同じ局面の行をまとめる。
        let low = 0;
        let high = size;
        let first: SfenLine | null = null;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            const line = await sfenLineFrom(middle, high);
            if (!line) {
                high = middle;
                continue;
            }
            // 壊れた局面の行が混ざっていると並びを当てにできないので、引かずに断る。
            if (!line.valid) throw new YaneuraOuBookError("notBook");
            if (line.key < key) low = line.start + 1;
            else {
                if (line.key === key && (!first || line.start < first.start)) first = line;
                high = middle;
            }
        }
        if (!first) return null;
        // 最初の行から 1 つの読み取りで読み進め、同じ局面が続く間の手をまとめる。
        const moves = new Map<string, YaneuraOuBookMove>();
        const reader = lineReader(first.end);
        for (;;) {
            const line = await reader.next();
            if (line === null || line === "beyond") break;
            if (line.sfen) {
                if (!line.complete) break;
                const parsed = toSfenLine(line);
                if (!parsed.valid) throw new YaneuraOuBookError("notBook");
                if (parsed.key !== key) break;
                continue;
            }
            if (line.long) continue;
            // 途中で切れたファイルの最後の行は、手・予想手・評価値・深さの 4 つの欄が揃うときだけ読む
            // （「5d5c+」が「5d5c」で切れると、元に無い不成の手になる）。
            if (!line.complete && line.head.trim().split(/\s+/).length < 4) continue;
            const move = parseMoveLine(line.head);
            if (move && !moves.has(move.usi)) moves.set(move.usi, move);
        }
        return [...moves.values()];
    };

    // 定跡を作る道具には、先後を反転した局面の組を片方だけ書き出すものがある（やねうら王の
    // makebook peta_shock）。やねうら王の読み込みと同じく、見つからなければ反転した局面で引き直す。
    // 評価値は指した側から見た値なので、反転しても変わらない。
    const lookup = async (key: string): Promise<YaneuraOuBookMove[] | null> => {
        const direct = await lookupKey(key);
        if (direct) return direct;
        const flipped = flippedBookKey(key);
        if (flipped === key) return null;
        const rows = await lookupKey(flipped);
        return rows?.map((row) => ({ ...row, usi: flippedUsiMove(row.usi) })) ?? null;
    };

    return { size: blob.size, lookup };
}

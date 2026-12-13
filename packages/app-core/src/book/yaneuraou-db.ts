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

/** 先頭の語が `sfen` の行（局面の行）か。手数などが欠けて壊れていても局面の行として扱う。 */
const isSfenLine = (line: string): boolean => /^sfen(?:\s|$)/.test(line);

/** 局面の行 (`sfen <盤面> <手番> <持ち駒> [<手数>]`) から、手数を除いたキーを取り出す。 */
function parseSfenLine(line: string): { key: string; valid: boolean } {
    // 区切りは空白とタブだけを認める（0xA0 などで区切った行は、局面の行だが壊れているとする）。
    const fields = line.trim().split(/[ \t]+/);
    const key = fields.slice(1, 4).join(" ");
    let valid =
        fields[0] === "sfen" &&
        (fields.length === 4 || (fields.length === 5 && /^\d+$/.test(fields[4])));
    if (valid) {
        try {
            normalizeBookKey(key);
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

/**
 * `blob` を開き、定跡のファイルとして読めるか（先頭の行と、`sfen` の行の並び）を確かめる。
 * `chunkBytes` は一度に読む大きさ（試験で小さくするため）。
 */
export async function openYaneuraOuBook(
    blob: Blob,
    { chunkBytes = 8192 }: { chunkBytes?: number } = {},
): Promise<YaneuraOuBook> {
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

    /** `offset` 以降・`limit` より前に始まる最初の `sfen` の行。無ければ null。 */
    const sfenLineFrom = async (offset: number, limit = size): Promise<SfenLine | null> => {
        // 1 行ずつ見る。`text` は位置 `base` から読んだ分、`index` は `text` の中の次の行の先頭。
        let base = Math.max(0, offset - 1);
        let text = "";
        let position = base;
        const fill = async (): Promise<boolean> => {
            if (position >= size) return false;
            text += await read(position, position + chunkBytes);
            position = Math.min(size, position + chunkBytes);
            return true;
        };
        /**
         * `from` 以降の改行の位置。読んだ分に無ければ続きを読む。ファイルの末尾なら -1。
         * `bounded` なら、改行が見つからないまま `limit` まで読んだところで -2 を返す
         * （その後ろで改行が見つかっても、次の行は `limit` より後ろに始まる）。
         */
        const newlineFrom = async (from: number, bounded: boolean): Promise<number> => {
            for (;;) {
                const found = text.indexOf("\n", from);
                if (found >= 0) return found;
                if (bounded && base + text.length >= limit) return -2;
                if (!(await fill())) return -1;
            }
        };
        let index = 0;
        if (offset > 0) {
            // `offset` の 1 バイト前から読み、そこを含む行の次の行から見る。
            const newline = await newlineFrom(0, true);
            if (newline < 0) return null;
            index = newline + 1;
        }
        for (;;) {
            // 二分探索の上限より後ろは、別の回で見る範囲なので読まない。
            if (base + index >= limit) return null;
            // 行の頭が `sfen` かを見分けるのに要る分（「sfen」と区切りの 5 文字）を読む。
            while (text.length - index < 5 && (await fill()));
            if (index >= text.length) return null;
            const isSfen = isSfenLine(text.slice(index, index + 5));
            // 局面の行は上限を越えても最後まで読む。そうでない行は上限まで読めば次の行は要らない。
            const newline = await newlineFrom(index, !isSfen);
            if (newline === -2) return null;
            const lineEnd = newline >= 0 ? newline + 1 : text.length;
            if (isSfen) {
                const line = text.slice(index, lineEnd);
                return { start: base + index, end: base + lineEnd, ...parseSfenLine(line) };
            }
            index = lineEnd;
            // 読み終えた分は捨てて、長い区間でも持つ文字列を大きくしない。
            if (index > chunkBytes) {
                text = text.slice(index);
                base += index;
                index = 0;
            }
        }
    };

    /**
     * 局面の手を、次の `sfen` の行の手前まで読む。`next` は次の `sfen` の行の先頭の位置（無ければ null）。
     * 1 バイトを 1 文字に読んでいるので、文字の数をそのままバイトの位置として足せる。
     */
    const readMoves = async (
        line: SfenLine,
    ): Promise<{ moves: YaneuraOuBookMove[]; next: number | null }> => {
        const moves: YaneuraOuBookMove[] = [];
        let position = line.end;
        let restStart = position;
        let rest = "";
        while (position < size) {
            const text = rest + (await read(position, position + chunkBytes));
            position += chunkBytes;
            const lines = text.split("\n");
            const tail = position < size ? (lines.pop() ?? "") : "";
            let lineStart = restStart;
            for (const raw of lines) {
                if (isSfenLine(raw)) return { moves, next: lineStart };
                const move = parseMoveLine(raw);
                if (move) moves.push(move);
                lineStart += raw.length + 1;
            }
            rest = tail;
            restStart = lineStart;
        }
        return { moves, next: null };
    };

    const head = await read(0, Math.min(size, 4096));
    const firstLine = head.split("\n", 1)[0]?.trim() ?? "";
    if (!firstLine.startsWith(HEADER) && !isSfenLine(firstLine))
        throw new YaneuraOuBookError("notBook");

    /** ファイルの最後の `sfen` の行。 */
    const lastSfenLine = async (): Promise<SfenLine | null> => {
        for (let span = chunkBytes; ; span *= 2) {
            let line = await sfenLineFrom(Math.max(0, size - span));
            if (line) {
                for (let next: SfenLine | null = line; next; next = await sfenLineFrom(next.end))
                    line = next;
                return line;
            }
            if (span >= size) return null;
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

    const lookup = async (key: string): Promise<YaneuraOuBookMove[] | null> => {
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
        const moves = new Map<string, YaneuraOuBookMove>();
        for (let line: SfenLine | null = first; line && line.key === key; ) {
            const read = await readMoves(line);
            for (const move of read.moves) if (!moves.has(move.usi)) moves.set(move.usi, move);
            line = read.next === null ? null : await sfenLineFrom(read.next);
            if (line && !line.valid) throw new YaneuraOuBookError("notBook");
        }
        return [...moves.values()];
    };

    return { size: blob.size, lookup };
}

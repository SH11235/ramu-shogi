/**
 * やねうら王形式の定跡ファイル（`#YANEURAOU-DB2016`、拡張子 .db）を、全部を読み込まずに局面ごとに引く。
 *
 * 定跡は数十万〜数百万局面（数百 MB〜数 GB）になり、全部を読むとブラウザの時間とメモリが足りない。
 * やねうら王が書き出すファイルは `sfen` の行が文字列の順に並ぶので、その並びを使って二分探索し、
 * 1 局面ごとに数 KB ずつだけ読む。
 */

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

const SFEN_PREFIX = "sfen ";
const HEADER = "#YANEURAOU-DB2016";
/** 並びを確かめるために見る `sfen` の行の数。 */
const ORDER_SAMPLES = 64;

interface SfenLine {
    /** 行の先頭のバイト位置。 */
    start: number;
    /** 行の次（改行の後）のバイト位置。 */
    end: number;
    key: string;
}

const decoder = new TextDecoder("utf-8");

/** `sfen <盤面> <手番> <持ち駒> [<手数>]` の行から、手数を除いたキーを取り出す。 */
function sfenLineKey(line: string): string | null {
    const fields = line.trim().split(/\s+/);
    if (fields[0] !== "sfen" || fields.length < 4) return null;
    return `${fields[1]} ${fields[2]} ${fields[3]}`;
}

function integerOrNull(field: string | undefined): number | null {
    if (field === undefined || !/^-?\d+$/.test(field)) return null;
    const value = Number(field);
    return Number.isSafeInteger(value) ? value : null;
}

function parseMoveLine(line: string): YaneuraOuBookMove | null {
    const fields = line.trim().split(/\s+/);
    if (!fields[0] || fields[0].startsWith("#") || fields[0].startsWith("//")) return null;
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
    const size = blob.size;
    const read = async (start: number, end: number): Promise<string> => {
        try {
            return decoder.decode(await blob.slice(start, Math.min(end, size)).arrayBuffer());
        } catch {
            throw new YaneuraOuBookError("readFailed");
        }
    };

    /** `offset` 以降で最初に始まる `sfen` の行。無ければ null。 */
    const sfenLineFrom = async (offset: number): Promise<SfenLine | null> => {
        // 行の先頭を見分けるため、1 バイト前から読んで「改行の直後」を探す（先頭の行は例外）。
        let position = Math.max(0, offset - 1);
        let carry = "";
        let carryStart = position;
        // 読んだ文字列の先頭が行の先頭か（ファイルの先頭、または前の回に行の先頭から持ち越したとき）。
        let atLineStart = offset === 0;
        while (position < size) {
            const text = carry + (await read(position, position + chunkBytes));
            const base = carryStart;
            let index = -1;
            if (atLineStart && text.startsWith(SFEN_PREFIX)) index = 0;
            else {
                const found = text.indexOf(`\n${SFEN_PREFIX}`);
                if (found >= 0) index = found + 1;
            }
            if (index >= 0) {
                const newline = text.indexOf("\n", index);
                if (newline >= 0 || position + chunkBytes >= size) {
                    const lineEnd = newline >= 0 ? newline + 1 : text.length;
                    const key = sfenLineKey(text.slice(index, lineEnd));
                    // 1 バイト文字だけの行なので、文字の位置とバイトの位置は一致する。
                    if (key) return { start: base + index, end: base + lineEnd, key };
                    carry = text.slice(lineEnd);
                    carryStart = base + lineEnd;
                    atLineStart = true;
                    position += chunkBytes;
                    continue;
                }
                // 行が読んだ範囲の外へ続くので、続きを足して読み直す。
                carry = text.slice(index);
                carryStart = base + index;
                atLineStart = true;
            } else {
                // 「\nsfen 」が読んだ範囲の境目にまたがっても見つかるよう、末尾を残す。
                const keep = Math.min(text.length, SFEN_PREFIX.length);
                carry = text.slice(text.length - keep);
                carryStart = base + text.length - keep;
                atLineStart = false;
            }
            position += chunkBytes;
        }
        return null;
    };

    /** `start` から始まる局面の手を、次の `sfen` の行の手前まで読む。 */
    const readMoves = async (line: SfenLine): Promise<YaneuraOuBookMove[]> => {
        const moves: YaneuraOuBookMove[] = [];
        let position = line.end;
        let rest = "";
        while (position < size) {
            const text = rest + (await read(position, position + chunkBytes));
            position += chunkBytes;
            const lines = text.split("\n");
            rest = position < size ? (lines.pop() ?? "") : "";
            for (const raw of lines) {
                if (raw.startsWith(SFEN_PREFIX)) return moves;
                const move = parseMoveLine(raw);
                if (move) moves.push(move);
            }
        }
        if (rest && !rest.startsWith(SFEN_PREFIX)) {
            const move = parseMoveLine(rest);
            if (move) moves.push(move);
        }
        return moves;
    };

    const head = await read(0, Math.min(size, 4096));
    const firstLine = head.split("\n", 1)[0]?.replace(/^﻿/, "").trim() ?? "";
    if (!firstLine.startsWith(HEADER) && !firstLine.startsWith(SFEN_PREFIX))
        throw new YaneuraOuBookError("notBook");

    // 並んでいないファイルは二分探索で引けないので、ところどころの `sfen` の行の順を見て断る。
    let previous: SfenLine | null = null;
    for (let i = 0; i <= ORDER_SAMPLES; i++) {
        const line = await sfenLineFrom(Math.floor((size * i) / ORDER_SAMPLES));
        if (!line) break;
        if (previous && line.start > previous.start && line.key < previous.key)
            throw new YaneuraOuBookError("unsorted");
        previous = line;
    }
    if (!previous) throw new YaneuraOuBookError("notBook");

    const lookup = async (key: string): Promise<YaneuraOuBookMove[] | null> => {
        // 同じ局面が続けて書かれていることがあるので、最初の行を探して、そこから同じ局面の行をまとめる。
        let low = 0;
        let high = size;
        let first: SfenLine | null = null;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            const line = await sfenLineFrom(middle);
            if (!line || line.start >= high) {
                high = middle;
                continue;
            }
            if (line.key < key) low = line.start + 1;
            else {
                if (line.key === key && (!first || line.start < first.start)) first = line;
                high = middle;
            }
        }
        if (!first) return null;
        const moves = new Map<string, YaneuraOuBookMove>();
        for (let line: SfenLine | null = first; line && line.key === key; ) {
            for (const move of await readMoves(line))
                if (!moves.has(move.usi)) moves.set(move.usi, move);
            line = await sfenLineFrom(line.end);
        }
        return [...moves.values()];
    };

    return { size, lookup };
}

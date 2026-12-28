import type { PositionState } from "@shogi/app-core";
import {
    decodeKifuFileBytes,
    MAX_KIFU_FILE_BYTES,
} from "@shogi/ui/components/shogi-match/utils/kifuImport";
import { type GivenRecord, readPosition, readRecord } from "./record";

/** 渡されたものが何だったか。 */
export type Given =
    | { kind: "record"; record: GivenRecord }
    /** 盤に並べる局面。 */
    | { kind: "position"; position: PositionState }
    | { kind: "book"; file: File; handle?: FileSystemFileHandle }
    | { kind: "image"; file: File }
    /** 文字ではあるが、棋譜としても局面としても読めない。 */
    | { kind: "unreadable"; text: string }
    | { kind: "unknownFile" }
    | { kind: "empty" };

const HEAD_BYTES = 4096;
const YBB_MAGIC = "YANE-BINBOOK";
const DB_MAGIC = "#YANEURAOU-DB";
const BOOK_NAME = /\.(?:db|ybb)$/i;
const IMAGE_NAME = /\.(?:png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;
const RECORD_NAME = /\.(?:kifu?|ki2u?|csa|sfen|usi|txt)$/i;
/** 見出しの無い `.db` は、`sfen` の行の次に、手・応手・評価値・深さの行が来る。 */
const DB_POSITION = /^sfen .+\r?\n\S{4,5} \S+ -?\d+ \d+/m;

export function readGivenText(text: string): Given {
    if (!text.trim()) return { kind: "empty" };
    const record = readRecord(text);
    return record ? { kind: "record", record } : { kind: "unreadable", text };
}

/** 並べている盤に写すものとして読む。 */
export function readGivenPosition(text: string): Given {
    if (!text.trim()) return { kind: "empty" };
    const position = readPosition(text);
    return position ? { kind: "position", position } : { kind: "unreadable", text };
}

/** 名前だけでは決めない。`.txt` の棋譜も、名前を変えた定跡も、中身で見分ける。 */
export async function readGivenFile(file: File, handle?: FileSystemFileHandle): Promise<Given> {
    const book: Given = { kind: "book", file, ...(handle && { handle }) };
    const head = new TextDecoder("latin1").decode(await file.slice(0, HEAD_BYTES).arrayBuffer());
    if (head.startsWith(YBB_MAGIC) || head.startsWith(DB_MAGIC) || DB_POSITION.test(head)) {
        return book;
    }
    if (file.type.startsWith("image/") || IMAGE_NAME.test(file.name)) {
        return { kind: "image", file };
    }
    // 壊れた定跡は、開くときに分かる理由で断る。
    if (BOOK_NAME.test(file.name)) return book;
    if (file.size > MAX_KIFU_FILE_BYTES) return { kind: "unknownFile" };
    const text = decodeKifuFileBytes(await file.arrayBuffer());
    const given = readGivenText(text);
    if (given.kind === "record") return given;
    const isText = RECORD_NAME.test(file.name) || file.type.startsWith("text/");
    return isText ? given : { kind: "unknownFile" };
}

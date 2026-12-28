import { splitLocalePrefix } from "@shogi/i18n";
import {
    decodeKifuFileBytes,
    MAX_KIFU_FILE_BYTES,
} from "@shogi/ui/components/shogi-match/utils/kifuImport";
import { parseSearch } from "../../../router-search";
import { readStart } from "../link";
import { walkLine } from "../positions";
import { hirateLine, isSampleOpening, SAMPLE_ID, sampleLine } from "../sample";
import { type BookSearch, readBookSearch } from "../search";
import { lineEnd } from "../view";
import { type GivenPosition, type GivenRecord, readPosition, readRecord } from "./record";

/** 渡されたものが何だったか。 */
export type Given =
    | { kind: "record"; record: GivenRecord }
    /** 盤に並べる局面。 */
    | { kind: "position"; position: GivenPosition }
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

/** 付属の定跡を指すこのアプリのリンクなら、書いてある手順と手数。 */
function bookLink(text: string): BookSearch | null {
    const written = text.trim();
    if (!URL.canParse(written)) return null;
    const { pathname, search } = new URL(written);
    if (splitLocalePrefix(pathname).path.replace(/\/$/, "") !== "/book") return null;
    const link = readBookSearch(parseSearch(search));
    const { opening, start, moves, ply } = link;
    const points = [opening, start, moves, ply].some((part) => part !== undefined);
    return link.book === SAMPLE_ID && points ? link : null;
}

/** 成る手の `+` は符号になっていて、手数も別に書いてあるので、字のまま読むと違う局面になる。 */
function readLink({ opening, start, moves, ply }: BookSearch): GivenRecord | null {
    const from = start === undefined ? hirateLine() : readStart(start);
    if (!from) return null;
    const isOpening = isSampleOpening(opening) && start === undefined && moves === undefined;
    // `+` は、URL を写す途中で空白に変わることがある。
    const shared = (moves ?? "").replaceAll(" ", "+").split(".").filter(Boolean);
    const usi = isOpening ? sampleLine(opening).moves : shared;
    // 手順の手数は指し終えた手の数で、SFEN の手数は次に指す手の番号。
    const sfen = `sfen ${from.start} ${from.startPly + 1}`;
    const record = readRecord(`${sfen} moves ${usi.join(" ")}`);
    if (!record) return null;
    const { line } = record;
    const stopped = usi.at(line.moves.length);
    if (stopped !== undefined && line.moves.length === 0) return null;
    const cut = record.cut ?? (stopped === undefined ? null : { usi: null, written: stopped });
    const at = ply !== undefined && Math.min(Math.max(ply, line.startPly), lineEnd(line));
    return { ...record, cut, ...(at !== false && { ply: at }) };
}

export function readGivenText(text: string): Given {
    if (!text.trim()) return { kind: "empty" };
    const link = bookLink(text);
    const record = link ? readLink(link) : readRecord(text);
    return record ? { kind: "record", record } : { kind: "unreadable", text };
}

/** 棋譜の、開く手数の局面。 */
function positionOf({ line, cut, ply = lineEnd(line) }: GivenRecord): GivenPosition {
    const { position } = walkLine(line)[ply - line.startPly];
    return { position, stopped: ply === lineEnd(line) && cut ? { line, cut } : null };
}

/** 並べている盤に写すものとして読む。 */
export function readGivenPosition(text: string): Given {
    if (!text.trim()) return { kind: "empty" };
    const link = bookLink(text);
    const linked = link && readLink(link);
    const position = link ? linked && positionOf(linked) : readPosition(text);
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

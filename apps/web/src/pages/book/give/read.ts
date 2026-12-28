import { applyUsiMoveStrict, isStudyUsiMove, parseStudySfen } from "@shogi/app-core";
import { splitLocalePrefix } from "@shogi/i18n";
import {
    decodeKifuFileBytes,
    MAX_KIFU_FILE_BYTES,
} from "@shogi/ui/components/shogi-match/utils/kifuImport";
import { parseSearch } from "../../../router-search";
import { SITE_ORIGIN } from "../../../seo/route-meta";
import { readStart } from "../link";
import { walkLine } from "../positions";
import { hirateLine, isSampleOpening, SAMPLE_ID, sampleLine } from "../sample";
import { type BookSearch, readBookSearch } from "../search";
import { type CutMove, lineEnd } from "../view";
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

const WEB_LINK = /https?:\/\/[!-~]+/g;
/** 棋譜の見出しか、初めの手の行。棋譜に書き添えたリンクは読まない。 */
const RECORD_LINE =
    /^\s*(?:手合割|手数-|[先後上下]手(?:の持駒)?[：:]|V\d|P[I1-9+-]|[+-]\d{4}|1 +[1-9１-９])/m;

/** このアプリの、付属の定跡を指すリンクなら、書いてある手順と手数。 */
function bookSearch(written: string): BookSearch | null {
    if (!URL.canParse(written)) return null;
    const { hostname, pathname, search } = new URL(written);
    const site = new URL(SITE_ORIGIN).hostname;
    const isHere = hostname === window.location.hostname;
    if (!isHere && hostname !== site && !hostname.endsWith(`.${site}`)) return null;
    if (splitLocalePrefix(pathname).path.replace(/\/$/, "") !== "/book") return null;
    const link = readBookSearch(parseSearch(search));
    const { opening, start, moves, ply } = link;
    const points = [opening, start, moves, ply].some((part) => part !== undefined);
    return link.book === SAMPLE_ID && points ? link : null;
}

/** 前後の言葉と一緒に写したものからも、リンクを取り出す。 */
function bookLink(text: string): BookSearch | null {
    if (RECORD_LINE.test(text)) return null;
    for (const [found] of text.matchAll(WEB_LINK)) {
        const isWhole = found === text.trim();
        const link = bookSearch(isWhole ? found : found.replace(/[)\]}>"'.,;:!?]+$/, ""));
        if (link) return link;
    }
    return null;
}

const cutOf = (written: string): CutMove =>
    isStudyUsiMove(written) ? { usi: written } : { usi: null, written: written || undefined };

/** 成る手の `+` は符号になっていて、手数も別に書いてあるので、字のまま読むと違う局面になる。 */
function readLink({ opening, start, moves, ply }: BookSearch): GivenRecord | null {
    const from = start === undefined ? hirateLine() : readStart(start);
    if (!from) return null;
    // `+` は、URL を写す途中で空白に変わることがある。
    let written = moves?.replaceAll(" ", "+").split(".") ?? [];
    if (opening !== undefined && start === undefined && moves === undefined) {
        if (!isSampleOpening(opening)) return null;
        written = sampleLine(opening).moves;
    }
    const played: string[] = [];
    let position = parseStudySfen(from.start);
    for (const move of written) {
        const applied = applyUsiMoveStrict(position, move);
        if (!applied.ok) break;
        position = applied.next;
        played.push(move);
    }
    const stopped = written.at(played.length);
    if (stopped !== undefined && played.length === 0) return null;
    const line = { ...from, moves: played };
    return {
        line,
        names: null,
        cut: stopped === undefined ? null : cutOf(stopped),
        ...(ply !== undefined && { ply: Math.min(Math.max(ply, line.startPly), lineEnd(line)) }),
    };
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

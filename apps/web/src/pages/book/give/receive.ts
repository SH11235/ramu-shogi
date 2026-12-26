import type { OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { type BookView, type LineOrigin, lineEnd, type OpenLineOptions, openLine } from "../view";
import { landingOf } from "./landing";
import type { GivenRecord } from "./record";

export interface Received {
    line: GivenRecord["line"];
    from: LineOrigin;
    options: OpenLineOptions;
    /** 渡した直後の知らせ。見ていた局面をそのまま開くなら無い。 */
    message: string | null;
}

/** 渡された棋譜か局面を、開いている定跡のどこで開くか。 */
export async function receiveRecord(
    book: Pick<OpenBook, "line">,
    { line, names, cut, ply: shown }: GivenRecord,
    signal?: AbortSignal,
): Promise<Received> {
    if (line.moves.length === 0) {
        const from = shown === undefined ? "pasted" : "book";
        return { line, from, options: {}, message: null };
    }
    if (shown !== undefined) {
        return { line, from: "kifu", options: { ply: shown, names }, message: null };
    }
    const { positions } = await book.line(line, { signal });
    const { ply, bookPly } = landingOf(positions);
    const count = { n: line.moves.length };
    const message = cut
        ? t("bookPage.give.cut", { n: lineEnd(line) })
        : bookPly !== null && bookPly > line.startPly
          ? t("bookPage.give.recordUntil", { ...count, m: bookPly })
          : t("bookPage.give.record", count);
    return { line, from: "kifu", options: { ply, names }, message };
}

/** 定跡を開くと同時に棋譜を渡されたときの、最初の画面。 */
export const receivedView = (view: BookView, { line, from, options }: Received): BookView => ({
    ...openLine(view, line, from, options).view,
    before: null,
});

/** その棋譜か局面を、もう渡されているか。 */
export function isOpenRecord({ kifu, from, line }: BookView, { line: given }: GivenRecord) {
    if (given.moves.length === 0) return from === "pasted" && line.start === given.start;
    return kifu?.line.start === given.start && kifu.line.moves.join() === given.moves.join();
}

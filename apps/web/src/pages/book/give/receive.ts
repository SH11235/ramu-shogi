import type { OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { type BookView, type LineOrigin, lineEnd, type OpenLineOptions, openLine } from "../view";
import { landingOf } from "./landing";
import type { GivenRecord } from "./record";

export interface Received {
    line: GivenRecord["line"];
    from: LineOrigin;
    options: OpenLineOptions;
    /** 渡した直後の知らせ。局面 1 つなら無い。 */
    message: string | null;
}

/** 渡された棋譜か局面を、開いている定跡のどこで開くか。 */
export async function receiveRecord(
    book: Pick<OpenBook, "line">,
    { line, names, cut }: GivenRecord,
    signal?: AbortSignal,
): Promise<Received> {
    if (line.moves.length === 0) {
        return { line, from: "placed", options: {}, message: null };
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

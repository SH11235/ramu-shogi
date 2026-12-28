import type { BookLine, OpenBook } from "@shogi/book-client";
import { openingAlong } from "../sample";
import {
    type BookView,
    type LineOrigin,
    lineEnd,
    type OpenLineOptions,
    onKifu,
    openLine,
} from "../view";
import { landingOf } from "./conclusion";
import type { GivenRecord } from "./record";

export interface Received {
    line: BookLine;
    from: LineOrigin;
    options: OpenLineOptions;
}

/**
 * 渡された局面 `start` が定跡にあれば、定跡の中の手順で開く形にする。無ければ、局面のままにする。
 */
export async function locate(
    book: Pick<OpenBook, "position" | "route">,
    line: BookLine,
    from: LineOrigin,
    signal?: AbortSignal,
): Promise<Received> {
    const asGiven: Received = { line, from, options: {} };
    const { known } = await book.position(line.start, signal);
    if (!known) return asGiven;
    const { line: route, mirrored } = await book.route(line.start, signal);
    // 先後が逆に載っている局面を開くと、渡されたのと違う盤になる。
    if (mirrored || route.moves.length === 0) return asGiven;
    return { line: route, from, options: { ply: lineEnd(route), given: true } };
}

/** 渡された棋譜か局面を、開いている定跡のどこで開くか。 */
export async function receiveRecord(
    book: Pick<OpenBook, "line" | "position" | "route">,
    { line, names, cut, ply }: GivenRecord,
    signal?: AbortSignal,
): Promise<Received> {
    if (line.moves.length === 0) {
        if (ply === undefined) return locate(book, line, "pasted", signal);
        return { line, from: "book", options: { given: true } };
    }
    const about = { names, cut };
    if (ply !== undefined) return { line, from: "kifu", options: { ...about, ply } };
    const { positions } = await book.line(line, { signal });
    return { line, from: "kifu", options: { ...about, ply: landingOf(positions) } };
}

/** 開いた手順にする。定跡の中の手順なら、見本の戦型の名前も付ける。 */
export const asOpened = ({ line, from, options }: Received): Received => ({
    line,
    from,
    options: {
        ...(from === "book" && { opening: openingAlong(line) ?? null }),
        ...options,
        opens: true,
    },
});

/** 定跡を開くと同時に棋譜か局面を渡されたときの、最初の画面。 */
export function receivedView(view: BookView, received: Received): BookView {
    const { line, from, options } = asOpened(received);
    return openLine(view, line, from, options).view;
}

/** 見ている手順のうち、渡された棋譜の終わりの手数。棋譜の上にいなければ null。 */
export const recordEnd = (view: BookView) => (onKifu(view) ? lineEnd(view.opened.line) : null);

/**
 * 途中で止めた棋譜の、終わりまでしか無いか。その先へ定跡の手を続けると、止めた手を飛ばして読めたように見える。
 * 終わりから自分で指した手があれば、続けてよい。
 */
export const stopsAtEnd = (view: BookView) =>
    onKifu(view) && !!view.opened.cut && lineEnd(view.line) <= lineEnd(view.opened.line);

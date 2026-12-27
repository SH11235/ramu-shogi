import { parseStudySfen, positionToBookKey } from "@shogi/app-core";
import type { BookLine, OpenBook, SeenPlace } from "@shogi/book-client";
import { isPlayable } from "./give/record";
import { walkLine } from "./positions";
import {
    hirateLine,
    isSampleOpening,
    openingOf,
    SAMPLE_ID,
    sampleLine,
    sampleView,
} from "./sample";
import type { BookSearch } from "./search";
import { EXTEND } from "./useBookLine";
import {
    type BookView,
    goTo,
    isLine,
    isStartPly,
    lineEnd,
    openLine,
    replacesBoard,
    restoreView,
    startView,
} from "./view";
import type { BookViewer } from "./viewer/context";

const isHirate = ({ start, startPly }: BookLine) => {
    const hirate = hirateLine();
    return start === hirate.start && startPly === hirate.startPly;
};

/** URL に出すもの。見本のほかは、履歴やしおりから局面が分からないように、印だけにする。 */
export function searchFor(
    { line, ply, panel, given, opened: { opening } }: BookView,
    book: string,
): BookSearch {
    const view = panel === "moves" || panel === "analyze" ? {} : { view: panel };
    if (given) return { book, given, ...view };
    if (book !== SAMPLE_ID) return { book, ...view };
    const moves = line.moves.join(".");
    const isOpening = isSampleOpening(opening) && moves === sampleLine(opening).moves.join(".");
    return {
        book,
        ...(opening && { opening }),
        ...(!isHirate(line) && { start: `${line.start} ${line.startPly}` }),
        ...(moves && !isOpening && { moves }),
        ply,
        ...view,
    };
}

/**
 * 共有するリンクに書くもの。URL だけではほかの端末で同じ局面を開けなければ null。手元の定跡・渡した棋譜・
 * 足した手の先と、盤にほかの局面を出している間がそう。
 */
export function sharedSearch(
    { view, line }: Pick<BookViewer, "view" | "line">,
    book: string,
): BookSearch | null {
    if (book !== SAMPLE_ID || view.given || replacesBoard(view.panel)) return null;
    const added = line.findIndex(({ move }, i) =>
        line[i - 1]?.moves.some(({ usi, origin }) => usi === move && origin === "added"),
    );
    const { startPly, moves } = view.line;
    if (added < 0) return searchFor({ ...view, panel: "moves" }, book);
    if (startPly + added <= view.ply) return null;
    const known = { ...view.line, moves: moves.slice(0, added - 1) };
    return searchFor({ ...view, line: known, panel: "moves" }, book);
}

function readStart(start: string): BookLine | null {
    const written = /^(.+) (\d+)$/.exec(start);
    if (!written) return null;
    const startPly = Number(written[2]);
    try {
        const position = parseStudySfen(written[1]);
        if (!isStartPly(startPly) || !isPlayable(position)) return null;
        return { start: positionToBookKey(position), startPly, moves: [] };
    } catch {
        return null;
    }
}

/**
 * 見本の定跡のリンクが指す局面。戦型の手順から分かれていれば、分かれた所へ戻れる形にする。
 * 読めない所があれば、読めた所までの手数を `readUntil` で返す。
 */
export async function linkedView(
    book: Pick<OpenBook, "line">,
    { opening, start, moves = "", ply }: BookSearch,
    signal: AbortSignal,
): Promise<{ view: BookView; readUntil: number | null }> {
    const first = sampleView(isSampleOpening(opening) ? opening : null);
    const { positions } = await book.line(first.line, { extend: EXTEND, signal });
    const shown = positions.flatMap(({ move }) => move ?? []);
    const from = start === undefined ? hirateLine() : readStart(start);
    if (!from) return { view: first, readUntil: first.ply };
    if (start === undefined && !moves) {
        return { view: goTo(first, ply ?? first.ply, shown).view, readUntil: null };
    }

    // 成る手の `+` は、URL を写す途中で空白に変わることがある。
    const written = moves ? moves.replaceAll(" ", "+").split(".") : [];
    const played = walkLine({ ...from, moves: written }).flatMap(({ move }) => move ?? []);
    const line = { ...from, moves: played };
    const apart = played.findIndex((move, i) => move !== shown[i]);
    const shared = isHirate(from) ? (apart < 0 ? played.length : apart) : first.ply;
    const { view } = openLine(
        goTo(first, shared, shown).view,
        line,
        isHirate(from) ? "book" : "similar",
        { ply: ply ?? lineEnd(line) },
    );
    return { view, readUntil: played.length < written.length ? lineEnd(line) : null };
}

/** 端末に残す、いま見ている所。見本の戦型は、戦型ごとに最後に見ていた所を 1 つ残す。 */
export function seenPlace(view: BookView): SeenPlace {
    const { line, ply, given, opened } = view;
    const id = given ?? opened.opening;
    return { line, ply, ...(id && { id }), view };
}

/** 端末に残っていた所から続ける画面。読めない形なら null。 */
export function seenView({ line, ply, view }: SeenPlace, book: string): BookView | null {
    const kept = restoreView(view);
    if (kept) return { ...kept, panel: "moves" };
    if (!isLine(line)) return null;
    const opening = book === SAMPLE_ID ? openingOf(line) : undefined;
    return startView(line, ply, { opening });
}

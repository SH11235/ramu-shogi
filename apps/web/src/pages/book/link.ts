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
    searchedFrom,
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

type SharedView = Pick<BookViewer, "book" | "view" | "line" | "current">;

/** 足した手を指した後の、初めの手数。いまの手順に足した手が無ければ null。 */
function addedPly({ line }: Pick<BookViewer, "line">): number | null {
    const index = line.findIndex(({ move }, i) =>
        line[i - 1]?.moves.some(({ usi, origin }) => usi === move && origin === "added"),
    );
    return index < 0 ? null : line[index].ply;
}

/**
 * いまの局面を、ほかの端末でも同じ定跡で開けるか。手元の定跡、足した手の先、定跡に無い渡された局面と、盤に
 * ほかの局面を出している間は開けない。
 */
export function isShared({ book, view, line, current }: SharedView): boolean {
    if (book.id !== SAMPLE_ID || replacesBoard(view.panel)) return false;
    const added = addedPly({ line });
    if (added !== null && added <= view.ply) return false;
    if (!view.given) return true;
    return current.known === true && current.moves.some(({ origin }) => origin !== "added");
}

/** 共有するリンクに書くもの。渡された棋譜や局面の先なら、そこまでの手順でなく、定跡の中の手順を書く。 */
export async function sharedSearch({ book, view, line, current }: SharedView): Promise<BookSearch> {
    if (view.given) {
        const { line: route, mirrored } = await book.route(current.sfen);
        const found = !mirrored && route.moves.length > 0;
        const start = { start: current.sfen, startPly: current.ply, moves: [] };
        return searchFor(startView(found ? route : start, Number.POSITIVE_INFINITY), book.id);
    }
    const added = addedPly({ line });
    const { startPly, moves } = view.line;
    const known = added === null ? moves : moves.slice(0, added - startPly - 1);
    return searchFor({ ...view, line: { ...view.line, moves: known }, panel: "moves" }, book.id);
}

/** URL に書いた、手順の始まりの局面と手数。読めなければ null。 */
export function readStart(start: string): BookLine | null {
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
    const shared = apart < 0 ? played.length : apart;
    const at = { ply: ply ?? lineEnd(line) };
    const { view } = isHirate(from)
        ? openLine(goTo(first, shared, shown).view, line, "book", at)
        : openLine(first, line, "similar", { ...at, opens: true });
    return { view, readUntil: played.length < written.length ? lineEnd(line) : null };
}

/** 端末に残す、いま見ている所。見本の戦型は、戦型ごとに最後に見ていた所を 1 つ残す。 */
export function seenPlace(view: BookView): SeenPlace {
    const { line, ply, given } = view;
    const id = given ?? searchedFrom(view).opened.opening;
    return { line, ply, ...(id && { id }), view };
}

/**
 * いま見ている所を、「続きから」で開けるように端末に残す。入口から欄で始めて、後ろの盤をまだ見ていない間は、
 * 前に見ていた所を残しておく。
 */
export function rememberPlace(book: Pick<OpenBook, "remember">, view: BookView) {
    if (!view.startsInPanel) book.remember(seenPlace(view));
}

/** 端末に残っていた所から続ける画面。読めない形なら null。 */
export function seenView({ line, ply, view }: SeenPlace, book: string): BookView | null {
    const kept = restoreView(view);
    if (kept) return { ...kept, panel: "moves" };
    if (!isLine(line)) return null;
    const opening = book === SAMPLE_ID ? openingOf(line) : undefined;
    return startView(line, ply, { opening });
}

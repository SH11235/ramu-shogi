import type { BookLine, SimilarPosition } from "@shogi/book-client";

export const BOOK_PANELS = [
    "moves",
    "image",
    "place",
    "analyze",
    "added",
    "export",
    "cut",
] as const;
export type BookPanel = (typeof BOOK_PANELS)[number];

const LINE_ORIGINS = ["book", "kifu", "similar", "image", "placed", "pasted"] as const;
/** どこから来た手順か。 */
export type LineOrigin = (typeof LINE_ORIGINS)[number];

/** 似た局面を探した元の局面と、出した札。 */
export interface SimilarOrigin extends BookRoute {
    found: SimilarPosition[];
    index: number;
}

/** 手順と、その中で見ている局面。 */
export interface BookRoute {
    /** `moves` は通った手だけ。棋譜だけは、渡されたときから全部の手を持つ。 */
    line: BookLine;
    from: LineOrigin;
    ply: number;
    /** 似た局面から来た手順なら、その元。 */
    similar: SimilarOrigin | null;
}

export interface KifuRecord {
    line: BookLine;
    /** 棋譜の上で最後に見ていた手数。 */
    ply: number;
    names: [string, string] | null;
}

export interface BookView extends BookRoute {
    /** `前の手順へ` の行き先。直前の 1 つだけ。 */
    before: BookRoute | null;
    /** 渡した棋譜。分岐しても消さない。 */
    kifu: KifuRecord | null;
    panel: BookPanel;
    flipped: boolean;
}

export interface ViewChange {
    view: BookView;
    history: "push" | "replace";
}

export const lineEnd = ({ startPly, moves }: BookLine) => startPly + moves.length;

/** 開始局面に書ける手数の上限。桁の多い数は、1 手進めても変わらなくなる。 */
const MAX_PLY = 10_000;

export const isStartPly = (ply: unknown) =>
    Number.isInteger(ply) && (ply as number) >= 0 && (ply as number) <= MAX_PLY;

const clampPly = (line: BookLine, ply: number) =>
    Math.max(line.startPly, Math.min(ply, lineEnd(line)));

/** 手順をたどって来たのでない局面の手数。先手番は偶数、後手番は奇数にする。 */
export const plyForTurn = (ply: number, turn: "sente" | "gote") =>
    (ply % 2 === 0) === (turn === "sente") ? ply : ply + 1;

export function startView(line: BookLine, ply = line.startPly): BookView {
    return {
        line,
        from: "book",
        ply: clampPly(line, ply),
        similar: null,
        before: null,
        kifu: null,
        panel: "moves",
        flipped: false,
    };
}

/** 渡した棋譜の手順の上にいるか。棋譜の終わりから先へ延ばしていてもよい。 */
export function onKifu({ kifu, from, line }: BookView): boolean {
    return (
        kifu !== null &&
        from === "kifu" &&
        kifu.line.start === line.start &&
        kifu.line.moves.every((move, i) => move === line.moves[i])
    );
}

const routeOf = ({ line, from, ply, similar }: BookRoute): BookRoute => ({
    line,
    from,
    ply,
    similar,
});

/** 盤を差し替えて使う欄は、別の手順へ移ったら閉じる。 */
const panelAfterMove = (panel: BookPanel): BookPanel =>
    panel === "image" || panel === "place" ? "moves" : panel;

function moveTo(
    view: BookView,
    route: BookRoute,
    before: BookRoute | null = routeOf(view),
): ViewChange {
    return {
        view: { ...view, ...route, before, panel: panelAfterMove(view.panel) },
        history: "push",
    };
}

/**
 * 同じ手順の別の手数へ。`shown` は、延ばした先も含めて画面に出ている手。
 * 延ばした先へ進んだら、進んだ所までを通った手にする。
 */
export function goTo(view: BookView, ply: number, shown: readonly string[]): ViewChange {
    const { startPly, moves } = view.line;
    const target = Math.max(startPly, Math.min(ply, startPly + shown.length));
    const line =
        target > startPly + moves.length
            ? { ...view.line, moves: shown.slice(0, target - startPly) }
            : view.line;
    const kifu =
        view.kifu && onKifu(view)
            ? { ...view.kifu, ply: clampPly(view.kifu.line, target) }
            : view.kifu;
    return { view: { ...view, line, ply: target, kifu }, history: "replace" };
}

/**
 * 手数 `at` の局面で `usi` を選ぶ。手順の続きならそのまま進み、違えば分岐する。
 * `then` は、続けて指す手。
 */
export function choose(
    view: BookView,
    usi: string,
    shown: readonly string[],
    at = view.ply,
    then: readonly string[] = [],
): ViewChange {
    const index = at - view.line.startPly;
    const moves = [usi, ...then];
    const ply = at + moves.length;
    if (moves.every((move, i) => shown[index + i] === move)) return goTo(view, ply, shown);
    return moveTo(view, {
        line: { ...view.line, moves: [...shown.slice(0, index), ...moves] },
        // 棋譜から分かれた手順は、もう棋譜ではない。
        from: view.from === "kifu" ? "book" : view.from,
        ply,
        similar: view.similar,
    });
}

export interface OpenLineOptions {
    ply?: number;
    names?: [string, string] | null;
}

export function openLine(
    view: BookView,
    line: BookLine,
    from: LineOrigin,
    { ply = line.startPly, names = null }: OpenLineOptions = {},
): ViewChange {
    const target = clampPly(line, ply);
    const change = moveTo(view, { line, from, ply: target, similar: null });
    const kifu = from === "kifu" ? { line, ply: target, names } : view.kifu;
    return { ...change, view: { ...change.view, kifu } };
}

/** 似た局面の札を開く。同じときに見つかった札へ移っても、探した元の局面は変わらない。 */
export function openSimilar(view: BookView, found: SimilarPosition[], index: number): ViewChange {
    const searched = view.similar?.found === found ? view.similar : null;
    const origin = routeOf(searched ?? view);
    const { sfen, turn } = found[index];
    const startPly = plyForTurn(origin.ply, turn);
    return moveTo(
        { ...view, panel: "moves" },
        {
            line: { start: sfen, startPly, moves: [] },
            from: "similar",
            ply: startPly,
            similar: { ...origin, found, index },
        },
        searched ? view.before : routeOf(view),
    );
}

const same = (view: BookView): ViewChange => ({ view, history: "replace" });

/** 元の手順の、手数 `at` の局面で `usi` を選ぶ。指した手ならその先へ、違う手なら分岐する。 */
export function chooseInOrigin(view: BookView, usi: string, at: number): ViewChange {
    if (!view.similar) return same(view);
    const origin = { ...view, ...routeOf(view.similar), ply: at };
    const { view: chosen } = choose(origin, usi, origin.line.moves);
    return { view: { ...chosen, before: routeOf(view) }, history: "push" };
}

export function previousLine(view: BookView): ViewChange {
    return view.before ? moveTo(view, view.before) : same(view);
}

export const canReturnToKifu = (view: BookView) => view.kifu !== null && !onKifu(view);

export function backToKifu(view: BookView): ViewChange {
    if (!view.kifu || !canReturnToKifu(view)) return same(view);
    const { line, ply } = view.kifu;
    return moveTo(view, { line, from: "kifu", ply, similar: null });
}

/** 似た局面を探した元の手順へ。`ply` を省くと、探した局面。 */
export function backToOrigin(view: BookView, ply = view.similar?.ply): ViewChange {
    if (!view.similar || ply === undefined) return same(view);
    const origin = routeOf(view.similar);
    return moveTo(view, { ...origin, ply: clampPly(origin.line, ply) });
}

type Place = Pick<BookRoute, "line" | "ply">;

const isSamePlace = (a: Place, b: Place) =>
    a.ply === b.ply &&
    a.line.start === b.line.start &&
    a.line.startPly === b.line.startPly &&
    a.line.moves.length === b.line.moves.length &&
    a.line.moves.every((move, i) => move === b.line.moves[i]);

export type WayBack = "origin" | "kifu" | "previous";

/** 帰り道。先のものほど優先して見せる。同じ所へ着くものは、先の 1 つだけにする。 */
export function waysBack(view: BookView): WayBack[] {
    const ways: { way: WayBack; to: Place }[] = [];
    const add = (way: WayBack, to: Place | null) => {
        if (to && !ways.some((other) => isSamePlace(other.to, to))) ways.push({ way, to });
    };
    add("origin", view.similar);
    add("kifu", canReturnToKifu(view) ? view.kifu : null);
    add("previous", view.before);
    return ways.map(({ way }) => way);
}

/** 似た局面の札を開いたところ。ここから手を進めると、探した局面との違いは意味を失う。 */
export const isAtSimilar = ({ similar, line, ply, panel }: BookView) =>
    similar !== null && ply === line.startPly && panel === "moves";

export function setPanel(view: BookView, panel: BookPanel): ViewChange {
    const opens = panel !== "moves" && panel !== view.panel;
    return { view: { ...view, panel }, history: opens ? "push" : "replace" };
}

export const flip = (view: BookView): ViewChange => same({ ...view, flipped: !view.flipped });

/** 棋譜で、手数 `ply` の局面から指した手。棋譜と違う手順の上なら null。 */
export function kifuMoveAt({ kifu, line }: BookView, ply: number): string | null {
    if (!kifu || kifu.line.start !== line.start) return null;
    const index = ply - line.startPly;
    const shared = line.moves.slice(0, index).every((move, i) => move === kifu.line.moves[i]);
    return shared ? (kifu.line.moves[index] ?? null) : null;
}

/** 分かれる前に指していた手。`ply` は、その手が指された後の手数。分かれた所でだけ返る。 */
export function previousMoveAt({ before, line }: BookView, ply: number): string | null {
    if (!before || before.line.start !== line.start) return null;
    const index = ply - line.startPly - 1;
    const branched = line.moves.findIndex((move, i) => move !== before.line.moves[i]);
    return branched === index ? (before.line.moves[index] ?? null) : null;
}

export interface BookSearch {
    /** 見本は `sample`。手元のファイルは、開いたときに作る無作為な印。 */
    book?: string;
    ply?: number;
    view?: Exclude<BookPanel, "moves">;
    /** 見本の戦型の名前。 */
    opening?: string;
}

/** 手順・局面・評価値・ファイル名は URL に出さない。 */
export function searchOf(view: BookView, book: string, opening?: string): BookSearch {
    return {
        book,
        ...(opening ? { opening } : {}),
        ply: view.ply,
        ...(view.panel === "moves" ? {} : { view: view.panel }),
    };
}

/** 途中の画像・並べかけの盤・書き出しは、読み込み直すと残らない。 */
export const panelAfterReload = (panel: BookPanel | undefined): BookPanel =>
    panel === "analyze" || panel === "added" || panel === "cut" ? panel : "moves";

export const isLine = (value: unknown): value is BookLine => {
    const line = value as Partial<BookLine> | null | undefined;
    return (
        typeof line?.start === "string" &&
        isStartPly(line.startPly) &&
        Array.isArray(line.moves) &&
        line.moves.every((move) => typeof move === "string")
    );
};

/** 端末に残っていた、最後に見ていた手順。読めない形なら null。 */
export const lastView = (last: { line: BookLine; ply: number } | null | undefined) =>
    last && isLine(last.line) ? startView(last.line, last.ply) : null;

const isPlyOf = (line: BookLine, ply: unknown) =>
    Number.isInteger(ply) && clampPly(line, ply as number) === ply;

const isOrigin = (value: unknown) => LINE_ORIGINS.some((origin) => origin === value);

const isRoute = (value: unknown): value is BookRoute => {
    const route = value as Partial<BookRoute> | null | undefined;
    if (!isLine(route?.line) || !isOrigin(route.from)) return false;
    if (!isPlyOf(route.line, route.ply)) return false;
    const { similar } = route;
    return (
        similar === null ||
        (isRoute(similar) &&
            Array.isArray(similar.found) &&
            similar.found[similar.index] !== undefined)
    );
};

/** `history.state` に残っていたもの。前の版が書いた形なら null。 */
export function restoreView(value: unknown): BookView | null {
    if (!isRoute(value)) return null;
    const { before, kifu, panel, flipped } = value as Partial<BookView>;
    if (before !== null && !isRoute(before)) return null;
    if (kifu !== null && !(isLine(kifu?.line) && isPlyOf(kifu.line, kifu.ply))) return null;
    if (!BOOK_PANELS.some((name) => name === panel) || typeof flipped !== "boolean") return null;
    return value as BookView;
}

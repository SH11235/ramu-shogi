import { createInitialPositionState, positionToBookKey } from "@shogi/app-core";
import type { BookLine, SimilarPosition } from "@shogi/book-client";
import { BOOK_PANELS, type BookPanel } from "./search";

const LINE_ORIGINS = ["book", "kifu", "similar", "image", "placed", "pasted"] as const;
/** どこから来た手順か。 */
export type LineOrigin = (typeof LINE_ORIGINS)[number];

/** 似た局面を探して出した札と、開いたもの。探した元の局面は `BookView` の `before` にある。 */
export interface SimilarChoice {
    found: SimilarPosition[];
    index: number;
}

/** 手順と、その中で見ている局面。 */
export interface BookRoute {
    /** `moves` は通った手だけ。棋譜だけは、渡されたときから全部の手を持つ。 */
    line: BookLine;
    from: LineOrigin;
    ply: number;
}

/** 棋譜を途中で止めた手。 */
export interface CutMove {
    /** 手の名前にできない書き方なら null。 */
    usi: string | null;
    /** 手の名前にできないときの、書かれていた字。手が抜けていれば省く。 */
    written?: string;
}

/** いま開いている手順。途中で分かれても残し、分かれる前に見ていた所へ戻れるようにする。 */
export interface OpenedLine {
    line: BookLine;
    /** 画面に出ていた、延ばした先も含む手。棋譜では、渡された手だけ。 */
    shown: readonly string[];
    from: LineOrigin;
    /** この手順の上で、最後に見ていた手数。 */
    ply: number;
    /** 見本の戦型の名前。 */
    opening: string | null;
    names: [string, string] | null;
    cut: CutMove | null;
    given: string | null;
    /** 似た局面を開いたときの、出ていた札。 */
    similar: SimilarChoice | null;
    /** 開くときに、盤を回した。前の画面へ戻ったら、盤の向きも戻す。 */
    turned?: boolean;
}

export interface BookView extends BookRoute {
    opened: OpenedLine;
    /** `opened` を開く直前の画面。続けて見る物でないもの (棋譜・戦型) を開いたときは、残さない。 */
    before: BookView | null;
    /** 渡された棋譜や局面なら、URL に手順の代わりに書く、無作為な印。 */
    given: string | null;
    panel: BookPanel;
    flipped: boolean;
    /**
     * 寄り道を始めた所。後のものほど新しい。続きの手を押して何手も進む前の局面と、自分で選んだ手順を捨てて、
     * その手前から別の手を試す前の局面。
     */
    left?: readonly BookRoute[];
    /**
     * 入口から欄で始めて、後ろの盤をまだ見ても動かしてもいない。欄を閉じると、選んでいない盤でなく、入口へ戻る。
     */
    startsInPanel?: boolean;
    /**
     * 最後に渡された画像の印。画像は履歴に残らないので、画像の欄を開いていた履歴が、いま持っている画像のものかを
     * 見分ける。
     */
    image?: string;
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

type Opening = Partial<Pick<OpenedLine, "opening" | "names" | "cut" | "given" | "similar">>;

const openedLine = (
    { line, from, ply }: BookRoute,
    { opening = null, names = null, cut = null, given = null, similar = null }: Opening = {},
): OpenedLine => ({ line, shown: line.moves, from, ply, opening, names, cut, given, similar });

export function startView(line: BookLine, ply = line.startPly, about?: Opening): BookView {
    const route = { line, from: "book", ply: clampPly(line, ply) } as const;
    const opened = openedLine(route, about);
    return { ...route, opened, before: null, given: opened.given, panel: "moves", flipped: false };
}

/** 前の画面をたどれる数。履歴に書くので、際限なく重ねない。 */
const DEPTH = 3;

const kept = (view: BookView | null, depth = DEPTH): BookView | null =>
    view && depth > 0 ? { ...view, panel: "moves", before: kept(view.before, depth - 1) } : null;

/**
 * `view` から切り出した定跡を開く画面。開いた手順の、分かれた所から先は切り出しに入らないので、
 * いまの手順を開いた手順にして、分かれた所や、似た局面を探した元へは戻さない。
 */
export const cutView = (view: BookView): BookView => ({
    ...view,
    opened: isAway(view) ? openedLine(view, { given: view.given }) : view.opened,
    before: null,
    panel: "moves",
    left: undefined,
});

/** 手順の、初めの `count` 手が、開いた手順と違うか。終わりの先へ延ばしただけなら、違わない。 */
const parts = ({ line, opened }: BookView, count: number) =>
    line.start !== opened.line.start ||
    line.startPly !== opened.line.startPly ||
    line.moves
        .slice(0, count)
        .some((move, i) => opened.shown[i] !== undefined && opened.shown[i] !== move);

/** 開いた手順から分かれているか。 */
export const isAway = (view: BookView) => parts(view, view.line.moves.length);

/** 開いた手順と同じ、最後の局面の手数。初めの局面から違えば、どの手数でもない。 */
function forkOf({ line, opened }: BookView): number {
    if (line.start !== opened.line.start || line.startPly !== opened.line.startPly) return -1;
    const { shown } = opened;
    const index = line.moves.findIndex((move, i) => shown[i] !== undefined && shown[i] !== move);
    return line.startPly + index;
}

/**
 * 開いた手順へ戻る道が要るか。いまの局面も、分かれる前に見ていた局面も、いまの手順の上にあれば要らない。
 * 棋譜でだけは、先の手を取り戻す道が要る。
 */
const needsReturn = (view: BookView) =>
    parts(view, Math.max(view.ply, view.opened.ply) - view.line.startPly) ||
    (view.opened.from === "kifu" && isAway(view));

/**
 * 開いた手順から分かれた、最初の手の手数。同じ局面から始まっていないか、分かれていなければ null。
 * 局面だけを渡されて開いた手順は、そこまでの手も自分では選んでいないので、分かれたとは言わない。
 */
export function branchPly({
    line,
    from,
    opened,
}: Pick<BookView, "line" | "from" | "opened">): number | null {
    if (from !== "book" && from !== "kifu") return null;
    if (line.start !== opened.line.start || line.startPly !== opened.line.startPly) return null;
    const { shown } = opened;
    const index = line.moves.findIndex((move, i) => i < shown.length && move !== shown[i]);
    return index < 0 ? null : line.startPly + index + 1;
}

const HIRATE = positionToBookKey(createInitialPositionState());

/** 盤だけを渡された局面から始まる手順か。その手数は、手番だけに意味がある。 */
export const startsLoose = ({ line, from }: Pick<BookRoute, "line" | "from">) =>
    from !== "book" && from !== "kifu" && line.start !== HIRATE;

/** 手数の分からない局面から始まる手順か。1 手目と書くと、初手に見える。 */
export const isUncounted = (view: Pick<BookRoute, "line" | "from">) =>
    startsLoose(view) && view.line.startPly <= 1;

/** 渡された局面と同じ局面に着く、定跡の手順か。渡された棋譜ではない。 */
export const isBookRoute = ({ line, from }: Pick<BookRoute, "line" | "from">) =>
    (from === "image" || from === "placed" || from === "pasted") && line.start === HIRATE;

/** 初めの局面を出しただけで、まだ何も見ていないか。 */
export const isUntouched = ({ line, from, opened }: BookView) =>
    from === "book" && opened.opening === null && line.moves.length === 0;

/** 渡された棋譜の手順の上にいるか。棋譜の終わりから先へ延ばしていてもよい。 */
export const onKifu = (view: BookView) => view.opened.from === "kifu" && !isAway(view);

/** 似た局面を探した元の画面。似た局面から始まる手順を見ていなければ null。 */
export const originOf = ({ from, before }: Pick<BookView, "from" | "before">) =>
    from === "similar" ? before : null;

/** 似た局面なら、それを探した元の画面。ほかはそのまま返す。 */
export const searchedFrom = (view: BookView): BookView =>
    view.opened.from === "similar" && view.before ? searchedFrom(view.before) : view;

/** 片方が、もう片方の続きになっているか。 */
const agrees = (a: BookLine, b: BookLine) =>
    a.start === b.start &&
    a.startPly === b.startPly &&
    a.moves.every((move, i) => b.moves[i] === undefined || b.moves[i] === move);

/** 覚えた所のうち、いまの手順の `ply` より手前か、いまの手順には無い先の手を持つもの。 */
function stillLeft({ left = [], line }: BookView, ply: number): readonly BookRoute[] {
    const isAhead = left.map((at) => at.ply < ply || !agrees(at.line, line));
    return left.slice(0, isAhead.lastIndexOf(true) + 1);
}

/** 覚えた手順に合流したら、先の手も戻し、覚えておくのをやめる。 */
function rejoin(view: BookView): BookView {
    const last = view.left?.at(-1);
    if (!last || last.line.moves.length <= view.line.moves.length || !agrees(last.line, view.line))
        return view;
    const { line, from } = last;
    return rejoin({ ...view, line, from, left: view.left?.slice(0, -1) });
}

/**
 * 盤が動いた後の画面。開いた手順の上にいれば、見ている所を覚える。同じ手順に合流したときは、先の手も戻す。
 */
function track(now: BookView, shown = now.opened.shown): BookView {
    const { left: _, startsInPanel: __, ...joined } = rejoin(now);
    const left = stillLeft(rejoin(now), now.ply);
    const view: BookView = left.length > 0 ? { ...joined, left } : joined;
    if (isAway(view)) return view;
    const { opened } = view;
    const line = view.line.moves.length < opened.line.moves.length ? opened.line : view.line;
    const isKifu = opened.from === "kifu";
    return {
        ...view,
        line,
        from: opened.from,
        opened: isKifu
            ? { ...opened, ply: clampPly(opened.line, view.ply) }
            : { ...opened, line, shown, ply: view.ply },
    };
}

/** 盤に、いまの手順と違う局面を出す欄か。 */
export const replacesBoard = (panel: BookPanel) => panel === "image" || panel === "place";

/** 入口から開く画面。 */
export const fromEntrance = (view: BookView): BookView => ({
    ...view,
    startsInPanel: replacesBoard(view.panel) && isUntouched(view),
});

/** 盤を差し替えて使う欄は、別の手順へ移ったら閉じる。 */
const panelAfterMove = (panel: BookPanel): BookPanel => (replacesBoard(panel) ? "moves" : panel);

const moveTo = (view: BookView, route: BookRoute, given = view.given): ViewChange => ({
    view: track({ ...view, ...route, given, panel: panelAfterMove(view.panel) }),
    history: "push",
});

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
    const next = track({ ...view, line, ply: target }, shown);
    // 端からは送れない。盤が動いていなければ、入口から始めた画面のままにする。
    const { startsInPanel } = target === view.ply ? view : next;
    return { view: { ...next, startsInPanel }, history: "replace" };
}

/**
 * 手数 `at` の局面から寄り道を始めるなら、いま見ている所を加えた、覚えておく所。開いた手順から分かれる所なら、
 * 開いた手順へ戻る道があるので加えない。
 */
function leftAt(
    view: BookView,
    shown: readonly string[],
    at: number,
    { leaps, parting }: { leaps: boolean; parting: boolean },
): readonly BookRoute[] {
    const left = stillLeft(view, at);
    const fork = isAway(view) ? forkOf(view) : null;
    if (fork === null ? parting : at === fork) return left;
    const last = left.at(-1);
    // 前に捨てた手順をまだ覚えていれば、その後に試した手は覚えない。
    const drops = parting && fork !== null && at < fork && (!last || agrees(last.line, view.line));
    if (!leaps && !drops) return left;
    const { line, from, ply } = view;
    const passed = shown.slice(0, Math.max(at - line.startPly, line.moves.length));
    return [...left, { line: { ...line, moves: passed }, from, ply }].slice(-DEPTH);
}

/**
 * 手数 `at` の局面で `usi` を選ぶ。手順の続きならそのまま進み、違えば分岐する。
 * `then` は、続けて指す手。何手も進むので、手順の続きでも、ブラウザの「戻る」で元の手数へ戻れるようにする。
 * `rest` は、前に通ったことのある、その先の手。
 */
export function choose(
    view: BookView,
    usi: string,
    shown: readonly string[],
    at = view.ply,
    then: readonly string[] = [],
    rest: readonly string[] = [],
): ViewChange {
    const index = at - view.line.startPly;
    const moves = [usi, ...then];
    const ply = at + moves.length;
    const leaps = then.length > 0;
    const parting = moves.some((move, i) => shown[index + i] !== move);
    const left = leftAt(view, shown, at, { leaps, parting });
    if (!parting) {
        const { view: next } = goTo({ ...view, left }, ply, shown);
        return { view: next, history: leaps ? "push" : "replace" };
    }
    return moveTo(
        { ...track(view, shown), left },
        {
            line: { ...view.line, moves: [...shown.slice(0, index), ...moves, ...rest] },
            // 棋譜から分かれた手順は、もう棋譜ではない。
            from: view.from === "kifu" ? "book" : view.from,
            ply,
        },
    );
}

export interface OpenLineOptions extends Partial<Pick<OpenedLine, "names" | "cut">> {
    ply?: number;
    /** 見本の戦型を選んだ。戦型を決める前の局面は null。 */
    opening?: string | null;
    /** 前の画面へは戻らない。棋譜と戦型は、いつもそうする。 */
    opens?: boolean;
    /** 渡された局面。端末の外に残る URL に、手順を書かない。 */
    given?: boolean;
    /** 盤の向き。省くと、前の画面へ戻らないものは先手を手前にし、ほかはいまの向きのままにする。 */
    flipped?: boolean;
}

export const newMark = () =>
    [...crypto.getRandomValues(new Uint8Array(8))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");

export function openLine(
    view: BookView,
    line: BookLine,
    from: LineOrigin,
    options: OpenLineOptions = {},
): ViewChange {
    const { ply = line.startPly, opening, names, cut } = options;
    const { opens = from === "kifu" || opening !== undefined } = options;
    const { given = from !== "book" && from !== "similar" } = options;
    const { flipped = !opens && view.flipped } = options;
    const route = { line, from, ply: clampPly(line, ply) };
    // 定跡の中の別の手順へ移っただけなら、開いたものは変わらない。
    if (!opens && from === "book" && !given) {
        return moveTo({ ...view, flipped, left: undefined }, route);
    }
    const mark = given ? newMark() : null;
    const opened = openedLine(route, { opening, names, cut, given: mark });
    const turned = flipped !== view.flipped;
    const next = {
        ...view,
        left: undefined,
        opened: turned ? { ...opened, turned } : opened,
        before: opens ? null : kept(view),
        flipped,
    };
    return moveTo(next, route, mark);
}

/** 似た局面の札を開く。同じときに見つかった札へ移っても、探した元の局面は変わらない。 */
export function openSimilar(view: BookView, found: SimilarPosition[], index: number): ViewChange {
    const origin = (view.opened.similar?.found === found ? view.before : null) ?? view;
    const { sfen, turn } = found[index];
    const startPly = plyForTurn(origin.ply, turn);
    const route: BookRoute = {
        line: { start: sfen, startPly, moves: [] },
        from: "similar",
        ply: startPly,
    };
    return moveTo(
        {
            ...view,
            left: undefined,
            opened: openedLine(route, { given: view.given, similar: { found, index } }),
            before: origin === view ? kept(view) : origin,
            // 検討の間に開いたら、その局面で検討を続ける。
            panel: isBrowsing(view) ? view.panel : "moves",
        },
        route,
    );
}

const same = (view: BookView): ViewChange => ({ view, history: "replace" });

/** 前の画面の、手数 `ply` の局面へ。 */
export function backTo(view: BookView, ply = view.before?.ply): ViewChange {
    const { before, opened, panel } = view;
    if (!before || ply === undefined) return same(view);
    // 開いた後に自分で回していたら、その向きのままにする。
    const flipped = opened.turned ? before.flipped : view.flipped;
    const back = {
        ...before,
        opened:
            flipped === before.flipped ? before.opened : { ...before.opened, turned: undefined },
        flipped,
        panel: panelAfterMove(panel),
        ply: clampPly(before.line, ply),
    };
    return { view: track(back), history: "push" };
}

/**
 * 最後に寄り道を始めた所。そこが開いた手順の上で、いまは開いた手順から分かれていれば、開いた手順へ戻るので null。
 */
function detourStart(view: BookView): BookRoute | null {
    const last = view.left?.at(-1);
    if (!last) return null;
    const isOff = isAway({ ...view, line: last.line });
    if (needsReturn(view) && !isOff) return null;
    const { line, from } = isAway(view) && !isOff ? view.opened : last;
    // 寄り道が、前の手順の先へ延びただけなら、延びた先の手も残す。
    const route = agrees(line, view.line) ? view : { line, from };
    return { line: route.line, from: route.from, ply: last.ply };
}

/** この画面を開いてから、いまの局面の前に見ていた所。開いた手順の上を順に来ただけなら null。 */
function placeOnOpened(view: BookView): BookRoute | null {
    const start = detourStart(view);
    if (start || !needsReturn(view)) return start;
    const { line, from, ply } = view.opened;
    return { line, from, ply };
}

/** 寄り道を始めた所へ戻るか。`"line"` は、手数は同じで、手順だけが替わるとき。 */
export function returnsToDetour(view: BookView): "ply" | "line" | null {
    const start = detourStart(view);
    if (!start) return null;
    return start.ply === view.ply && start.line !== view.line ? "line" : "ply";
}

/** 戻った先の画面。無ければ null。 */
export function backTarget(view: BookView): BookView | null {
    const place = placeOnOpened(view);
    return place ? { ...view, line: place.line, from: place.from, ply: place.ply } : view.before;
}

/** 分かれた所にいて、棋譜へ戻っても、盤は替わらずに先の手だけが替わるか。 */
export const isAtFork = (view: BookView) =>
    isAway(view) && view.ply === view.opened.ply && !parts(view, view.ply - view.line.startPly);

/** 寄り道の途中なら始めた所へ、開いた手順から分かれていれば分かれる前に見ていた局面へ、ほかは前の画面へ。 */
export function goBack(view: BookView): ViewChange {
    const place = placeOnOpened(view);
    if (!place) return backTo(view);
    const left = detourStart(view) ? view.left?.slice(0, -1) : undefined;
    return moveTo({ ...view, left }, place, view.opened.given);
}

/** 並べた駒から見つけた局面を開いていて、その手順の上にいるか。 */
export const isOnPlaced = (view: BookView) =>
    view.opened.from === "placed" && placeOnOpened(view) === null;

/**
 * 見つけた局面を続けて見られるように、駒を並べる欄へ戻る。その欄を閉じると、並べる前の画面に着く。
 * `opener` は、見つけた局面を開く直前の画面。まだ何も見ずに並べ始めていたときは、`before` に残らない。盤の向きは、
 * 開くときに回した分だけ戻す。
 */
export function backToPlaced(view: BookView, opener: BookView): ViewChange {
    if (view.before) return setPanel(backTo(view).view, "place");
    const flipped = view.opened.turned ? !view.flipped : view.flipped;
    return setPanel({ ...opener, flipped, panel: "moves" }, "place");
}

/** 次の手の欄を出している。検討も、同じ欄の中で行う。 */
export const isBrowsing = ({ panel }: BookView) => panel === "moves" || panel === "analyze";

/** 検討は次の手の欄の中で始まるので、「戻る」で止めるものにしない。 */
export function setPanel(view: BookView, panel: BookPanel): ViewChange {
    const startsInPanel = replacesBoard(panel) ? view.startsInPanel : undefined;
    const next = { ...view, panel, startsInPanel };
    return { view: next, history: isBrowsing(next) || panel === view.panel ? "replace" : "push" };
}

/** 印 `image` の画像を渡されて、画像の欄を開く。 */
export const openImage = (view: BookView, image: string): ViewChange =>
    setPanel({ ...view, image }, "image");

/** 自分で回した向きは、前の画面へ戻っても変えない。 */
export const flip = (view: BookView): ViewChange =>
    same({
        ...view,
        flipped: !view.flipped,
        opened: { ...view.opened, turned: undefined },
    });

/** 棋譜で、手数 `ply` の局面から指した手。棋譜と違う手順の上なら null。 */
export function kifuMoveAt({ opened, line }: BookView, ply: number): string | null {
    if (opened.from !== "kifu" || opened.line.start !== line.start) return null;
    const { moves } = opened.line;
    const index = ply - line.startPly;
    const shared = line.moves.slice(0, index).every((move, i) => move === moves[i]);
    return shared ? (moves[index] ?? null) : null;
}

/** 途中の画像と並べかけの盤は、読み込み直すと残らない。 */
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

const isPlyOf = (line: BookLine, ply: unknown) =>
    Number.isInteger(ply) && clampPly(line, ply as number) === ply;

const isOrigin = (value: unknown) => LINE_ORIGINS.some((origin) => origin === value);

const isRoute = (value: unknown): value is BookRoute => {
    const route = value as Partial<BookRoute> | null | undefined;
    if (!isLine(route?.line) || !isOrigin(route.from)) return false;
    return isPlyOf(route.line, route.ply);
};

const isSimilarChoice = (value: unknown): value is SimilarChoice => {
    const similar = value as Partial<SimilarChoice> | undefined;
    return Array.isArray(similar?.found) && similar.found[similar.index ?? -1] !== undefined;
};

const isOptional = (value: unknown, type: "string" | "object") =>
    value === null || typeof value === type;

const isOpened = (value: unknown): value is OpenedLine => {
    const opened = value as Partial<OpenedLine>;
    return (
        isRoute(value) &&
        Array.isArray(opened.shown) &&
        isOptional(opened.opening, "string") &&
        isOptional(opened.given, "string") &&
        isOptional(opened.names, "object") &&
        isOptional(opened.cut, "object") &&
        (opened.similar === null || isSimilarChoice(opened.similar)) &&
        ["boolean", "undefined"].includes(typeof opened.turned)
    );
};

/** `history.state` か端末に残っていたもの。前の版が書いた形なら null。 */
export function restoreView(value: unknown): BookView | null {
    if (!isRoute(value)) return null;
    const { opened, before, given, panel, flipped, left, startsInPanel, image } =
        value as Partial<BookView>;
    if (!isOpened(opened) || !isOptional(given, "string")) return null;
    if (image !== undefined && typeof image !== "string") return null;
    if (startsInPanel !== undefined && typeof startsInPanel !== "boolean") return null;
    if (left !== undefined && !(Array.isArray(left) && left.every(isRoute))) return null;
    if (!BOOK_PANELS.some((name) => name === panel) || typeof flipped !== "boolean") return null;
    if (before !== null && !restoreView(before)) return null;
    return value as BookView;
}

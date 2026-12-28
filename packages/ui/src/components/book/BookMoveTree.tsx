import type { StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
    boxLeft as boxLeftIn,
    boxTop as boxTopIn,
    drawnArea,
    edgePath,
    GRAPH_BOX_CLASS,
    GRAPH_LINE_CLASS,
    GRAPH_LINE_WIDTH,
    GRAPH_PATH_CLASS,
    GRAPH_TOGGLE_CLASS,
    type GraphArea,
    type GraphGeometry,
    isSameArea,
    layoutGraph,
    type Placed,
    turnMarkClass,
    useGraphPan,
    wheelPixels,
    wheelZoom,
    ZOOM_STEP,
} from "../book-tree-viewer/graphParts";
import { Button } from "../button";
import { ChevronIcon } from "../chevron-icon";
import { BEST_BAND, BookArrowMark, BookReadScore } from "./BookCandidate";
import { BookNoValue, BookScore } from "./BookText";
import { BRANCH } from "./branch";
import { lookHandlers } from "./lookHandlers";

/** 長さの単位は rem の 1/16。文字を大きくしたブラウザでは、箱も同じ割合で大きくなる。 */
const GEOMETRY: GraphGeometry = {
    // 手の名前・評価値・最善の続きが、どれも縮めずに入る大きさ。
    colWidth: 216,
    boxWidth: 194,
    rowHeight: 40,
    boxHeight: 32,
    headerHeight: 28,
    pad: 8,
    bend: 9,
};
const { rowHeight: ROW_HEIGHT, boxHeight: BOX_HEIGHT } = GEOMETRY;
const { headerHeight: HEADER_HEIGHT, pad: PAD } = GEOMETRY;
/** 箱と、次の列の箱の間。線だけを置く。 */
const COL_GAP = GEOMETRY.colWidth - GEOMETRY.boxWidth;

/** いまの手と次の手の 2 列が、`GEOMETRY` の大きさでは入らない枠の、いちばん狭い列。数は 1 つだけ書く。 */
const NARROW_COL = 174;

const isNarrowIn = (width: number) => width > 0 && width - PAD < 2 * GEOMETRY.colWidth;

/** 枠の右端で箱を切らないように、入る列の数で幅を分ける。`width` は枠の幅。 */
function geometryIn(width: number): GraphGeometry {
    if (width === 0) return GEOMETRY;
    const least = isNarrowIn(width) ? NARROW_COL : GEOMETRY.colWidth;
    // 箱の右の、次の列へ続く線も見せる。
    const colWidth = Math.max(
        least,
        (width - PAD) / Math.max(2, Math.floor((width - PAD) / least)),
    );
    return { ...GEOMETRY, colWidth, boxWidth: colWidth - COL_GAP };
}
const BAND_INSET = 3;
/** 開閉の丸の中心の、箱の右端から内側への距離と、押せる所の大きさ。 */
const TOGGLE_INSET = 15;
const TOGGLE_SIZE = 40;
/** いまの手順の線。ほかの枝と、太さではっきり分ける。 */
const PATH_WIDTH = 4;
/** 手の名前が読める拡大率だけを使う。 */
const MIN_ZOOM = 1 / ZOOM_STEP ** 2;
const MAX_ZOOM = ZOOM_STEP ** 2;
/** これより遠くへ送るときは、滑らかに送らずに跳ぶ（枠の大きさに対する割合）。 */
const SMOOTH_LIMIT = 1.5;
/** 送り終えたとみなすまでの、動かない時間。 */
const SETTLED_MS = 200;
/** 押した手は左へ動く。続けて押した 2 回目で、動いてきた別の手を選ばないように、この間は受けない。 */
const DOUBLE_PRESS_MS = 350;

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

const boxTop = (row: number) => boxTopIn(GEOMETRY, row);
const rem = (length: number) => `${length / 16}rem`;
const unitPx = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;

export interface BookTreeNode {
    /** 木を作り直しても、同じ手順の手なら替わらない。 */
    key: string;
    children: readonly number[];
    /** いまの手順の上にある。 */
    onPath: boolean;
    /** `more` は「ほか n」、`fold` はそれを戻す「たたむ」、`note` は枝の終わりに書く言葉。どれも手ではない。 */
    kind: "move" | "more" | "fold" | "note";
    /** 分かれた手を出しているか。分かれないなら null。 */
    fan: boolean | null;
}

export interface BookTreeBox {
    text: string;
    /** 読み上げと試験で使う、何手目の何の手か。 */
    label: string;
    /** 読み上げで `label` に続ける言葉。 */
    detail?: string;
    mark?: "☗" | "☖";
    /** 省くと、値を出さない。 */
    value?: number | null;
    /** その手の先に、定跡がどこまであるか。 */
    ahead?: string;
    /** 検討の読み。`ahead` の代わりに出す。狭い枠では、`value` の代わりに出す。 */
    read?: { score: StudyScore; mate: string };
    /** 盤の塗った矢印の手。手番の印か、検討の間は箱の全体を、矢印と同じ色で塗る。 */
    best?: boolean;
    /** 棋譜の手。手番の印を、盤の中を抜いた矢印と同じ形に替える。 */
    played?: boolean;
    /** 手の名前の後に、入るときだけ小さく書く言葉。 */
    tag?: string;
    /** 値の代わりに書く言葉。 */
    note?: string;
}

export interface BookMoveTreeProps {
    /** 先頭が根。 */
    nodes: readonly BookTreeNode[];
    /** 描く分だけ呼ぶ。 */
    describe: (id: number) => BookTreeBox;
    /** いまの局面へ進んだ手。 */
    current: number;
    /** 根の局面の手数。 */
    startPly: number;
    zoom: number;
    /** Ctrl＋ホイールで変える。省くと、変えられない。 */
    onZoom?: (zoom: number) => void;
    onSelect: (id: number) => void;
    onToggle: (id: number) => void;
    /** `more` か `fold` の箱を押した。 */
    onMore: (id: number) => void;
    onHover?: (id: number | null) => void;
    /** 箱の右端まで見えている手。先を開くボタンは、そのすぐ右に付く。 */
    onReach?: (keys: string[]) => void;
    /** 端まで送ったとき、外のページを送らない。 */
    contain: boolean;
    labels: {
        tree: string;
        start: string;
        ply: (n: number) => string;
        /**
         * 値と、その右に書くものの列の名前。検討の間は `reads` を渡し、次の手の列だけ替える。狭い枠では、
         * 値だけか、検討の間の次の手の列なら `reads` の `ahead` だけを出す。
         */
        value: string;
        ahead: string;
        reads?: { value: string; ahead: string };
        noValue: string;
        open: (move: string) => string;
        close: (move: string) => string;
        toCurrent: string;
    };
}

interface Reach {
    firstCol: number;
    lastCol: number;
    firstRow: number;
    lastRow: number;
}

/** 値と続きの列。見出しの言葉を、数の真上にそろえる。続きの列には、開閉の丸も入る。 */
const VALUE_COLUMN = "flex w-9 shrink-0 justify-end";
const AHEAD_COLUMN = "flex w-15 shrink-0 justify-end";
/** 狭い枠の、ただ 1 つの列。右に開閉の丸が入る。 */
const ONLY_COLUMN = "flex w-15 shrink-0 justify-end pe-5";

/** 手数を列、分かれた手を行にした、定跡の木。研究ノートの変化の木と同じ見た目にする。 */
export function BookMoveTree({
    nodes,
    describe,
    current,
    startPly,
    zoom,
    onZoom,
    onSelect,
    onToggle,
    onMore,
    onHover,
    onReach,
    contain,
    labels,
}: BookMoveTreeProps) {
    const frame = useRef<HTMLElement>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const geometry = geometryIn(size.width);
    const narrow = isNarrowIn(size.width);
    const { colWidth, boxWidth } = geometry;
    const boxLeft = (col: number) => boxLeftIn(geometry, col);
    const layout = layoutGraph((id) => nodes[id].children);
    const placed = layout.byId.get(current) ?? layout.items[0];
    const candidates = new Set(nodes[current].children);
    const parent = layout.items.find(({ id }) => nodes[id].children.includes(current));
    /** 枠に入る列の、いちばん上の行。 */
    const topRow = (leading: number) =>
        layout.items.reduce(
            (top, { col, row }) =>
                col >= placed.col - leading && col <= placed.col + 1 ? Math.min(top, row) : top,
            placed.row,
        );
    /** いまの手の並びの、いちばん上の行。 */
    const firstSibling = layout.byId.get(parent ? nodes[parent.id].children[0] : current)?.row;
    /** いまの手の候補の、いちばん下の行。 */
    const lastRow = nodes[current].children.reduce(
        (last, id) => Math.max(last, layout.byId.get(id)?.row ?? 0),
        placed.row,
    );

    /** 手が減っても、送った位置がずれないように残す高さ。 */
    const [floor, setFloor] = useState(0);
    const [area, setArea] = useState<GraphArea | null>(null);
    const [reach, setReach] = useState<Reach | null>(null);
    const [away, setAway] = useState(false);

    /** 前の手の列を左端に置く。次の手の列まで入らない狭い枠では、いまの手を左端に置く。 */
    const leading = size.width >= colWidth * 2 + boxWidth + PAD ? 1 : 0;
    const homeLeft = Math.max(0, boxLeft(placed.col - leading) - PAD);
    const width = Math.max(
        PAD * 2 + layout.cols * colWidth,
        boxLeft(layout.cols - 1 - leading) - PAD + size.width,
    );
    const height = Math.max(HEADER_HEIGHT + PAD * 2 + layout.rows * ROW_HEIGHT, floor);

    /** 自動で送った先。そこへ向かっている途中でもよい。利用者が自分で送ると null。 */
    const aimed = useRef<{ left: number; top: number } | null>(null);
    const release = () => {
        aimed.current = null;
    };
    function scrollTo(left: number, top: number, glides: boolean) {
        const element = frame.current;
        if (!element) return;
        const smooth =
            glides &&
            Math.abs(left - element.scrollLeft) < element.clientWidth * SMOOTH_LIMIT &&
            Math.abs(top - element.scrollTop) < element.clientHeight * SMOOTH_LIMIT &&
            !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        element.scrollTo({ left, top, behavior: smooth ? "smooth" : "auto" });
        aimed.current = { left, top };
    }

    const measure = useEffectEvent(() => {
        const element = frame.current;
        if (!element) return;
        const scale = zoom * unitPx();
        const next = drawnArea(element, scale);
        setArea((old) => (old && isSameArea(old, next) ? old : next));
        const left = element.scrollLeft / scale;
        const top = element.scrollTop / scale;
        const right = left + element.clientWidth / scale;
        const bottom = top + element.clientHeight / scale;
        const reached: Reach = {
            firstCol: Math.floor((left - PAD) / colWidth) - 1,
            lastCol: Math.ceil((right - boxLeft(0) - boxWidth) / colWidth) - 1,
            firstRow: Math.floor((top - PAD) / ROW_HEIGHT),
            lastRow: Math.ceil((bottom - HEADER_HEIGHT - PAD) / ROW_HEIGHT) - 1,
        };
        setReach((old) =>
            old &&
            old.firstCol === reached.firstCol &&
            old.lastCol === reached.lastCol &&
            old.firstRow === reached.firstRow &&
            old.lastRow === reached.lastRow
                ? old
                : reached,
        );
        const x = boxLeft(placed.col);
        const y = boxTop(placed.row);
        setAway(
            element.clientWidth > 0 &&
                (x + boxWidth / 2 < left ||
                    x + boxWidth / 2 > right ||
                    y + BOX_HEIGHT / 2 < top + HEADER_HEIGHT ||
                    y + BOX_HEIGHT / 2 > bottom),
        );
    });

    /** いまの手と、その候補が見える所へ送る。 */
    const follow = useEffectEvent((glides: boolean) => {
        const element = frame.current;
        if (!element?.clientWidth) return;
        const scale = zoom * unitPx();
        const visible = element.clientHeight / scale;
        const above = HEADER_HEIGHT + PAD / 2;
        const topOf = (row: number) => boxTop(row) - above;
        const bottom = boxTop(lastRow) + ROW_HEIGHT;
        // 見えている列を上端から並べる。入りきらなければ、いまの手の候補の終わりまでを入れる。
        let y = Math.max(topOf(topRow(leading)), bottom - visible);
        // 低い枠でも、いまの手がどの手から分かれたのか分かるように、候補の 3 行を残して上を見せる。
        const rows = Math.floor((visible - above) / ROW_HEIGHT);
        const peeks = Math.min(placed.row - (firstSibling ?? placed.row), Math.max(0, rows - 3));
        y = Math.max(0, Math.min(y, topOf(placed.row - peeks)));
        scrollTo(homeLeft * scale, y * scale, glides);
        // 木が低くて送りきれなければ、高さを足してから送り直す。
        setFloor(y + visible);
        // キーで選んでいるときは、フォーカスもいまの手へ移す。
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && focused.dataset.treeMove !== undefined) {
            element
                .querySelector<HTMLElement>("[data-tree-move][aria-current]")
                ?.focus({ preventScroll: true });
        }
        measure();
    });

    const reachAim = useEffectEvent(() => {
        const element = frame.current;
        const aim = aimed.current;
        if (element && aim && aim.top > element.scrollTop) scrollTo(aim.left, aim.top, true);
    });
    useLayoutEffect(() => {
        if (floor > 0) reachAim();
    }, [floor]);

    const resize = useEffectEvent(() => {
        const element = frame.current;
        if (!element) return;
        const scale = zoom * unitPx();
        const next = { width: element.clientWidth / scale, height: element.clientHeight / scale };
        setSize((old) => (old.width === next.width && old.height === next.height ? old : next));
    });
    useLayoutEffect(() => {
        const element = frame.current;
        if (!element) return;
        resize();
        const observer = new ResizeObserver(() => resize());
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    /** 前に描いた木の、手ごとの行と、いまの手。 */
    const before = useRef<{ rows: ReadonlyMap<string, number>; target: string } | null>(null);
    /** 開け閉めした手。 */
    const folded = useRef<{ key: string; opens: boolean } | null>(null);
    // 手順の次の手だけがあって、候補が後から届いたら、送り直す。
    const target = `${nodes[current].key}:${candidates.size > 1}`;
    const settle = useEffectEvent(({ items }: typeof layout) => {
        const element = frame.current;
        const old = before.current;
        const fold = folded.current;
        before.current = {
            rows: new Map(items.map(({ id, row }) => [nodes[id].key, row])),
            target,
        };
        folded.current = null;
        if (!element?.clientWidth || !old) return;
        // 手が増えて行がずれても、開け閉めした手か、いまの手を、画面の同じ所に残す。
        const key = fold?.key ?? nodes[current].key;
        const item = items.find(({ id }) => nodes[id].key === key);
        const from = old.rows.get(key);
        const shift = item && from !== undefined ? item.row - from : 0;
        if (shift !== 0) {
            const length = shift * ROW_HEIGHT * zoom * unitPx();
            element.scrollTop += length;
            if (aimed.current) aimed.current.top += length;
        }
        if (fold) {
            if (fold.opens && item) reveal(item);
        } else if (old.target !== target) follow(true);
        else if (shift !== 0 && aimed.current) follow(false);
    });
    useLayoutEffect(() => settle(layout), [layout]);

    /** 開いた手が右や下に隠れていたら、見える所まで送る。開いた所は隠さない。 */
    function reveal({ id, col, row }: Placed) {
        const element = frame.current;
        const end = layout.byId.get(nodes[id].children.at(-1) ?? -1);
        if (!element || !end) return;
        const scale = zoom * unitPx();
        const right = (boxLeft(end.col) + boxWidth + PAD) * scale - element.clientWidth;
        const bottom = (boxTop(end.row) + ROW_HEIGHT) * scale - element.clientHeight;
        const left = Math.min(right, (boxLeft(col) - PAD) * scale);
        const top = Math.min(bottom, (boxTop(row) - HEADER_HEIGHT - PAD) * scale);
        if (left <= element.scrollLeft && top <= element.scrollTop) return;
        scrollTo(Math.max(left, element.scrollLeft), Math.max(top, element.scrollTop), true);
        // 続きが届いても、いまの手へ送り戻さない。
        release();
    }

    useLayoutEffect(() => {
        if (size.width > 0 && size.height > 0) follow(false);
    }, [size]);

    /** ホイールで拡大率を変えた所の、枠の中の位置。 */
    const zoomAt = useRef<{ x: number; y: number } | null>(null);
    const drawnZoom = useRef(zoom);
    /** いまの手の、枠の中の位置。見えていなければ null。 */
    function currentAt(drawn: number) {
        const element = frame.current;
        if (!element) return null;
        const scale = drawn * unitPx();
        const x = (boxLeft(placed.col) + boxWidth / 2) * scale - element.scrollLeft;
        const y = (boxTop(placed.row) + BOX_HEIGHT / 2) * scale - element.scrollTop;
        const isSeen = x >= 0 && x <= element.clientWidth && y >= 0 && y <= element.clientHeight;
        return isSeen ? { x, y } : null;
    }
    // 拡大率を変えても、マウスの下か、いまの手か、枠の中央にある木の位置を動かさない。
    const rescale = useEffectEvent((next: number) => {
        const element = frame.current;
        const ratio = next / drawnZoom.current;
        const at = zoomAt.current ?? currentAt(drawnZoom.current);
        drawnZoom.current = next;
        zoomAt.current = null;
        if (element && ratio !== 1) {
            const x = at?.x ?? element.clientWidth / 2;
            const y = at?.y ?? element.clientHeight / 2;
            release();
            element.scrollTo({
                left: (element.scrollLeft + x) * ratio - x,
                top: (element.scrollTop + y) * ratio - y,
            });
        }
        measure();
    });
    useLayoutEffect(() => rescale(zoom), [zoom]);

    const onWheel = useEffectEvent((event: WheelEvent) => {
        const element = frame.current;
        if (!element) return;
        release();
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            const box = element.getBoundingClientRect();
            zoomAt.current = { x: event.clientX - box.left, y: event.clientY - box.top };
            onZoom?.(clampZoom(zoom * wheelZoom(event, element.clientHeight)));
            return;
        }
        // 縦に送れない木では、縦のホイールを横に送る（Shift を押さなくても深い手へ進めるように）。
        if (event.shiftKey || event.deltaX !== 0) return;
        if (element.scrollHeight > element.clientHeight + 1) return;
        event.preventDefault();
        element.scrollLeft += wheelPixels(event, event.deltaY, element.clientWidth);
    });
    useEffect(() => {
        const element = frame.current;
        if (!element) return;
        const listener = (event: WheelEvent) => onWheel(event);
        element.addEventListener("wheel", listener, { passive: false });
        return () => element.removeEventListener("wheel", listener);
    }, []);

    const { panning, handlers } = useGraphPan(release);

    const reached = reach
        ? layout.items
              .filter(
                  ({ col, row }) =>
                      col >= reach.firstCol &&
                      col <= reach.lastCol &&
                      row >= reach.firstRow &&
                      row <= reach.lastRow,
              )
              .map(({ id }) => nodes[id].key)
              .join("\n")
        : "";
    const report = useEffectEvent((keys: string) => onReach?.(keys ? keys.split("\n") : []));
    useEffect(() => report(reached), [reached]);

    /**
     * 分かれた手の並びは、列ごとに高さが違う。利用者が横へ送った先が白いままなら、その列の、いまの手順の手まで
     * 縦に送る。いまの手順が無い列では、いちばん近い手まで。
     */
    const bringNear = useEffectEvent(() => {
        const element = frame.current;
        if (!element?.clientWidth || panning || aimed.current) return;
        const scale = zoom * unitPx();
        const isWithin = (at: number, from: number, length: number) =>
            at * scale >= from && at * scale <= from + length;
        const across = layout.items.filter(
            ({ id, col }) =>
                nodes[id].kind === "move" &&
                isWithin(boxLeft(col) + boxWidth / 2, element.scrollLeft, element.clientWidth),
        );
        const isSeen = across.some(({ row }) =>
            isWithin(
                boxTop(row) + BOX_HEIGHT / 2 - HEADER_HEIGHT,
                element.scrollTop,
                element.clientHeight - HEADER_HEIGHT * scale,
            ),
        );
        if (isSeen) return;
        const middle = (element.scrollTop + element.clientHeight / 2) / scale;
        const [near] = across.sort(
            (a, b) =>
                Number(nodes[b.id].onPath) - Number(nodes[a.id].onPath) ||
                Math.abs(boxTop(a.row) - middle) - Math.abs(boxTop(b.row) - middle),
        );
        if (!near) return follow(true);
        const top = boxTop(near.row) * scale - element.clientHeight / 2;
        scrollTo(element.scrollLeft, Math.max(0, top), true);
        release();
    });
    const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
    const waitToSettle = () => {
        clearTimeout(settling.current);
        settling.current = setTimeout(() => bringNear(), SETTLED_MS);
    };
    // つかんで送ったときは、離してから数える。
    useEffect(() => {
        if (panning) return;
        const timer = setTimeout(() => bringNear(), SETTLED_MS);
        return () => {
            clearTimeout(timer);
            clearTimeout(settling.current);
        };
    }, [panning]);

    const namesAt = (col: number) =>
        labels.reads && col === placed.col + 1 ? labels.reads : labels;

    const pressedAt = useRef(Number.NEGATIVE_INFINITY);
    function select(id: number) {
        const now = performance.now();
        if (now - pressedAt.current < DOUBLE_PRESS_MS) return;
        pressedAt.current = now;
        onSelect(id);
    }

    // 枠の大きさを測るまで（測れない環境も）は全部描く。
    const drawn: GraphArea =
        area && size.width > 0 ? clip(area, width, height) : { left: 0, top: 0, width, height };
    const near = (x1: number, y1: number, x2: number, y2: number) =>
        x2 >= drawn.left &&
        x1 <= drawn.left + drawn.width &&
        y2 >= drawn.top &&
        y1 <= drawn.top + drawn.height;
    const lines: string[] = [];
    const pathLines: string[] = [];
    const bands: { x: number; y: number; width: number; height: number }[] = [];
    for (const from of layout.items) {
        const children = nodes[from.id].children.flatMap((id) => layout.byId.get(id) ?? []);
        for (const to of children) {
            if (
                !near(
                    boxLeft(from.col) + boxWidth,
                    boxTop(from.row),
                    boxLeft(to.col),
                    boxTop(to.row) + BOX_HEIGHT,
                )
            )
                continue;
            const isPath = nodes[from.id].onPath && nodes[to.id].onPath;
            (isPath ? pathLines : lines).push(edgePath(geometry, from, to, drawn));
        }
        const first = children.at(0);
        const last = children.at(-1);
        if (!first || !last || first === last) continue;
        const band = {
            x: boxLeft(first.col) - BAND_INSET,
            y: boxTop(first.row) - BAND_INSET,
            width: boxWidth + BAND_INSET * 2,
            height: boxTop(last.row) - boxTop(first.row) + BOX_HEIGHT + BAND_INSET * 2,
        };
        if (near(band.x, band.y, band.x + band.width, band.y + band.height)) bands.push(band);
    }
    const shown = layout.items.filter(({ id, col, row }) => {
        const x = boxLeft(col);
        const y = boxTop(row);
        return id === current || near(x, y, x + colWidth, y + BOX_HEIGHT);
    });

    return (
        <div className="relative h-full min-h-0 min-w-0 overflow-hidden">
            <section
                ref={frame}
                aria-label={labels.tree}
                tabIndex={-1}
                onScroll={() => {
                    measure();
                    waitToSettle();
                }}
                {...handlers}
                // 手を押したのでなければ、つかんだか、スクロールバーで送り始めた。
                onPointerDownCapture={({ target }) => {
                    if (!(target as Element).closest("button")) release();
                }}
                onTouchMove={release}
                className={cn(
                    "size-full overflow-auto outline-none [overflow-anchor:none]",
                    contain && "overscroll-contain",
                    panning ? "cursor-grabbing select-none" : "cursor-grab",
                )}
            >
                <div
                    className="relative"
                    style={{
                        width: rem(width * zoom),
                        height: rem(height * zoom),
                    }}
                >
                    <div
                        className="absolute top-0 left-0"
                        style={{ width: rem(width), height: rem(height), zoom }}
                    >
                        <div
                            aria-hidden="true"
                            className="sticky top-0 z-10 border-b border-border bg-wafuu-washi text-xs text-wafuu-sumi-light"
                            style={{ height: rem(HEADER_HEIGHT) }}
                        >
                            {Array.from({ length: layout.cols }, (_, col) => col)
                                .filter((col) =>
                                    near(
                                        boxLeft(col),
                                        drawn.top,
                                        boxLeft(col) + boxWidth,
                                        drawn.top,
                                    ),
                                )
                                .map((col) => (
                                    <span
                                        key={col}
                                        className={cn(
                                            "absolute inset-y-0 flex items-center gap-1 px-[calc(0.375rem+1px)] whitespace-nowrap",
                                            col === placed.col && "font-semibold text-wafuu-sumi",
                                        )}
                                        style={{ left: rem(boxLeft(col)), width: rem(boxWidth) }}
                                    >
                                        <span className="flex-1">
                                            {col === 0 ? labels.start : labels.ply(col + startPly)}
                                        </span>
                                        {col > 0 && (
                                            <ColumnNames
                                                {...namesAt(col)}
                                                reads={labels.reads && col === placed.col + 1}
                                                narrow={narrow}
                                            />
                                        )}
                                    </span>
                                ))}
                        </div>
                        <svg
                            aria-hidden="true"
                            className="pointer-events-none absolute"
                            style={{
                                left: rem(drawn.left),
                                top: rem(drawn.top),
                                width: rem(drawn.width),
                                height: rem(drawn.height),
                            }}
                            viewBox={`${drawn.left} ${drawn.top} ${drawn.width} ${drawn.height}`}
                        >
                            {bands.map((band) => (
                                <rect
                                    key={`${band.x}:${band.y}`}
                                    {...band}
                                    rx={6}
                                    className="fill-wafuu-kincha/10 stroke-wafuu-kincha/30"
                                    strokeWidth={1}
                                />
                            ))}
                            <path
                                d={lines.join("")}
                                className={GRAPH_LINE_CLASS}
                                strokeWidth={GRAPH_LINE_WIDTH}
                            />
                            <path
                                d={pathLines.join("")}
                                className={GRAPH_PATH_CLASS}
                                strokeWidth={PATH_WIDTH}
                            />
                        </svg>
                        {shown.map(({ id, col, row }) => (
                            <TreeBox
                                key={nodes[id].key}
                                node={nodes[id]}
                                box={describe(id)}
                                left={boxLeft(col)}
                                width={boxWidth}
                                top={boxTop(row)}
                                current={id === current}
                                narrow={narrow}
                                labels={labels}
                                onPress={() =>
                                    nodes[id].kind === "move" ? select(id) : onMore(id)
                                }
                                onToggle={() => {
                                    folded.current = {
                                        key: nodes[id].key,
                                        opens: nodes[id].fan === false,
                                    };
                                    onToggle(id);
                                }}
                                onHover={
                                    onHover && candidates.has(id) && nodes[id].kind === "move"
                                        ? (over) => onHover(over ? id : null)
                                        : undefined
                                }
                            />
                        ))}
                    </div>
                </div>
            </section>
            {away && (
                <Button
                    variant="outline"
                    // 手数の行に重ねると、送っても見出しが読めない。
                    className="absolute right-2 bottom-2 z-20 h-8 px-3 text-xs shadow-sm after:absolute after:inset-x-0 after:-inset-y-1"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => follow(true)}
                >
                    {labels.toCurrent}
                </Button>
            )}
        </div>
    );
}

interface ColumnNamesProps {
    value: string;
    ahead: string;
    /** 検討の間の、次の手の列。 */
    reads?: boolean;
    narrow: boolean;
}

function ColumnNames({ value, ahead, reads, narrow }: ColumnNamesProps) {
    if (narrow) return <span className={ONLY_COLUMN}>{reads ? ahead : value}</span>;
    return (
        <>
            <span className={VALUE_COLUMN}>{value}</span>
            <span className={AHEAD_COLUMN}>{ahead}</span>
        </>
    );
}

interface BookTreeZoomProps {
    zoom: number;
    onZoom: (zoom: number) => void;
    labels: { zoomIn: string; zoomOut: string };
}

/** 木の拡大・縮小。箱に重ねず、欄の見出しに置く。枝の開閉の印と見分けられるように、虫眼鏡にする。 */
export function BookTreeZoom({ zoom, onZoom, labels }: BookTreeZoomProps) {
    const steps = [
        { label: labels.zoomOut, to: clampZoom(zoom / ZOOM_STEP), plus: false },
        { label: labels.zoomIn, to: clampZoom(zoom * ZOOM_STEP), plus: true },
    ];
    return (
        <span className="flex shrink-0">
            {steps.map(({ label, to, plus }) => (
                <Button
                    key={label}
                    variant="ghost"
                    size="icon"
                    aria-label={label}
                    title={label}
                    disabled={to === zoom}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onZoom(to)}
                >
                    <ZoomIcon plus={plus} />
                </Button>
            ))}
        </span>
    );
}

function ZoomIcon({ plus }: { plus: boolean }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="size-5 fill-none stroke-current"
            strokeWidth={1.6}
            strokeLinecap="round"
        >
            <circle cx={8.5} cy={8.5} r={5.5} />
            <path d={`M12.8 12.8L17 17M6 8.5H11${plus ? "M8.5 6V11" : ""}`} />
        </svg>
    );
}

/** 範囲を木の中に収める（線の層が木より大きいと、その分だけ送れる幅が増えてしまう）。 */
function clip({ left, top, width, height }: GraphArea, maxWidth: number, maxHeight: number) {
    const x = Math.min(left, maxWidth);
    const y = Math.min(top, maxHeight);
    return {
        left: x,
        top: y,
        width: Math.max(0, Math.min(left + width, maxWidth) - x),
        height: Math.max(0, Math.min(top + height, maxHeight) - y),
    };
}

interface TreeBoxProps {
    node: BookTreeNode;
    box: BookTreeBox;
    left: number;
    top: number;
    width: number;
    current: boolean;
    narrow: boolean;
    labels: BookMoveTreeProps["labels"];
    onPress: () => void;
    onToggle: () => void;
    onHover?: (over: boolean) => void;
}

function TreeBox({
    node: { kind, onPath, fan },
    box: { text, label, detail, mark, value, ahead, read, best, played, tag, note },
    left,
    top,
    width,
    current,
    narrow,
    labels,
    onPress,
    onToggle,
    onHover,
}: TreeBoxProps) {
    const style = {
        left: rem(left),
        top: rem(top),
        width: rem(width),
        height: rem(BOX_HEIGHT),
    };
    const turn = mark === "☗" ? "sente" : "gote";
    const score =
        value == null ? <BookNoValue label={labels.noValue} /> : <BookScore value={value} />;
    if (kind === "note") {
        return (
            <span
                className="absolute flex items-center px-1.5 text-xs whitespace-nowrap text-wafuu-sumi"
                style={style}
            >
                {text}
            </span>
        );
    }
    return (
        <>
            <button
                type="button"
                data-tree-move={kind === "move" ? "" : undefined}
                aria-label={detail ? `${label} ${detail}` : label}
                aria-current={current ? "step" : undefined}
                data-usage-action={kind === "move" && !onPath ? BRANCH.usageAction : undefined}
                // マウスで押した所にフォーカスが移ると、続けて押した Home・End・Space がそのボタンに効く。
                onMouseDown={(event) => event.preventDefault()}
                onClick={onPress}
                // 木が動いて箱がマウスの下に来ただけのときは、動いた量が 0 になる。
                {...lookHandlers(onHover)}
                className={cn(
                    GRAPH_BOX_CLASS,
                    // 箱は細く見せ、押せる所は行の高さいっぱいにする。
                    "cursor-pointer whitespace-nowrap after:absolute after:-inset-y-1 after:inset-x-0 after:content-['']",
                    "border-border",
                    kind === "move" ? "bg-wafuu-washi-warm" : "bg-background",
                    best && read && BEST_BAND[turn],
                    onPath && "font-semibold",
                    current && "border-wafuu-sumi bg-wafuu-kin/40",
                )}
                style={style}
            >
                {mark && (played || (best && read)) ? (
                    <span className="-mx-0.5 flex">
                        <BookArrowMark turn={turn} filled={best === true} />
                    </span>
                ) : (
                    mark && (
                        <span
                            aria-hidden="true"
                            className={
                                best
                                    ? cn(
                                          "flex size-4 shrink-0 items-center justify-center rounded-full font-mono text-xs",
                                          turn === "sente"
                                              ? "bg-wafuu-shu text-wafuu-shu-fg"
                                              : "bg-wafuu-ai text-wafuu-ai-fg",
                                      )
                                    : turnMarkClass(mark)
                            }
                        >
                            {best ? 1 : mark}
                        </span>
                    )
                )}
                {/* 印が入らなければ、折り返して隠す。 */}
                <span className="flex h-5 min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden text-sm leading-5">
                    <span className={cn([...text].length > 4 && "text-xs leading-5")}>{text}</span>
                    {tag && <span className="text-xs leading-5 font-normal">{tag}</span>}
                </span>
                {kind !== "move" && (
                    <ChevronIcon className="opacity-100" expanded={kind === "fold"} />
                )}
                {note && <span className={cn("shrink-0", fan !== null && "pe-5")}>{note}</span>}
                {value !== undefined &&
                    (narrow ? (
                        <span className={ONLY_COLUMN}>
                            {read ? <BookReadScore {...read} /> : score}
                        </span>
                    ) : (
                        <>
                            <span className={VALUE_COLUMN}>{score}</span>
                            <span
                                className={cn(
                                    AHEAD_COLUMN,
                                    "text-wafuu-sumi-light",
                                    fan !== null && "pe-5",
                                )}
                            >
                                {read ? <BookReadScore {...read} /> : ahead}
                            </span>
                        </>
                    ))}
            </button>
            {fan !== null && (
                <button
                    type="button"
                    aria-label={fan ? labels.close(label) : labels.open(label)}
                    aria-expanded={fan}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={onToggle}
                    className="absolute flex cursor-pointer items-center justify-center rounded-full focus-visible:focus-ring-inset"
                    style={{
                        left: rem(left + width - TOGGLE_INSET - TOGGLE_SIZE / 2),
                        top: rem(top + (BOX_HEIGHT - TOGGLE_SIZE) / 2),
                        width: rem(TOGGLE_SIZE),
                        height: rem(TOGGLE_SIZE),
                    }}
                >
                    <span aria-hidden="true" className={cn(GRAPH_TOGGLE_CLASS, "size-5")}>
                        {/* 枝は右へ開く。閉じるときは、左へ畳む。 */}
                        <ChevronIcon
                            className={cn("opacity-100", fan ? "rotate-90" : "-rotate-90")}
                        />
                    </span>
                </button>
            )}
        </>
    );
}

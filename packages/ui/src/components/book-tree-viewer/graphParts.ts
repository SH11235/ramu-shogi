import { type PointerEvent, useRef, useState } from "react";

/** 木の 1 手の箱と、その並びの間隔。手数が列、分かれた手が行になる。 */
export interface GraphGeometry {
    colWidth: number;
    boxWidth: number;
    rowHeight: number;
    boxHeight: number;
    headerHeight: number;
    pad: number;
    /** 線の曲がり角の、子の箱からの距離。 */
    bend?: number;
}

export interface Placed {
    id: number;
    col: number;
    row: number;
}

export interface GraphLayout {
    items: Placed[];
    byId: Map<number, Placed>;
    cols: number;
    rows: number;
}

/** 木の中の範囲（拡大率を掛ける前の木の座標）。 */
export interface GraphArea {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** 手の箱・開閉の丸・線の見た目。 */
export const GRAPH_BOX_CLASS =
    "absolute flex items-center gap-1 rounded border px-1.5 text-left text-xs text-wafuu-sumi transition-colors hover:border-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const GRAPH_TOGGLE_CLASS =
    "flex items-center justify-center rounded-full border border-wafuu-kincha bg-background text-xs leading-none text-wafuu-sumi-light hover:border-wafuu-sumi hover:text-wafuu-sumi";
export const GRAPH_LINE_CLASS = "fill-none stroke-wafuu-kincha";
export const GRAPH_PATH_CLASS = "fill-none stroke-wafuu-sumi";
export const GRAPH_LINE_WIDTH = 1.5;
export const GRAPH_PATH_WIDTH = 2.5;
export const turnMarkClass = (mark: string) => (mark === "☗" ? "text-wafuu-shu" : "text-wafuu-ai");

/** ボタン 1 回で変える拡大率の倍率。 */
export const ZOOM_STEP = 1.25;
/** Ctrl＋ホイールの 1px あたりの拡大率の変わり方（指数で変える）。 */
const WHEEL_ZOOM_RATE = 0.002;
const WHEEL_LINE_PX = 16;

/** 見えている範囲の外にも、この幅（px、拡大率を掛ける前）までは手を描いておく（送ったときに描き遅れが見えないように）。 */
const CULL_MARGIN = 400;
/** 描く範囲をそろえる刻み。刻みをまたいだときだけ描き直す。 */
const AREA_STEP = 200;

/**
 * 手数を列、分かれた手を行に置く。最初の手は親と同じ行、2 番目からは前の兄弟の下に置き、
 * 列ごとに空いている一番上の行へ詰める（別の枝が深い列を使っていても、浅い列の分岐は近くに並ぶ）。
 * 先のある手は、同じ列の前の手から下へ伸びる線と重ならない行に置く。深い 1 本道でも呼び出しが
 * 積まれないよう、再帰を使わない。根の番号は 0。
 */
export function layoutGraph(childrenOf: (id: number) => readonly number[]): GraphLayout {
    const colNext: number[] = [];
    const lineEnd: number[] = [];
    const items: Placed[] = [];
    let cols = 0;
    let rows = 0;
    const place = (id: number, col: number, minRow: number) => {
        const children = childrenOf(id);
        const open = children.length > 0;
        const row = Math.max(minRow, colNext[col] ?? 0, open ? (lineEnd[col] ?? 0) : 0);
        colNext[col] = row + 1;
        items.push({ id, col, row });
        cols = Math.max(cols, col + 1);
        rows = Math.max(rows, row + 1);
        return { col, row, open, children, next: 0, last: row };
    };
    const stack = [place(0, 0, 0)];
    while (stack.length) {
        const frame = stack[stack.length - 1];
        if (frame.next >= frame.children.length) {
            if (frame.open) lineEnd[frame.col] = Math.max(lineEnd[frame.col] ?? 0, frame.last + 1);
            stack.pop();
            continue;
        }
        const minRow = frame.next === 0 ? frame.row : frame.last + 1;
        const child = place(frame.children[frame.next], frame.col + 1, minRow);
        frame.next++;
        frame.last = child.row;
        stack.push(child);
    }
    return { items, byId: new Map(items.map((item) => [item.id, item])), cols, rows };
}

export const boxLeft = ({ pad, colWidth }: GraphGeometry, col: number) => pad + col * colWidth;
export const boxTop = ({ headerHeight, pad, rowHeight }: GraphGeometry, row: number) =>
    headerHeight + pad + row * rowHeight;

/**
 * 親から子への線。描く範囲の外は切り落とす（遠い親から下りる縦線が数万 px になり、そのまま描くと
 * 送るたびの描き直しが重い）。
 */
export function edgePath(geometry: GraphGeometry, parent: Placed, child: Placed, area: GraphArea) {
    const { boxWidth, boxHeight, bend = 10 } = geometry;
    const x1 = boxLeft(geometry, parent.col) + boxWidth;
    const x2 = boxLeft(geometry, child.col);
    // 曲がり角は子の手の近くに置く（親の手の右に出す開閉の丸と重ならないように）。
    const xm = x2 - bend;
    const y1 = boxTop(geometry, parent.row) + boxHeight / 2;
    const y2 = boxTop(geometry, child.row) + boxHeight / 2;
    const top = area.top;
    const bottom = area.top + area.height;
    const inside = (y: number) => y >= top && y <= bottom;
    if (y1 === y2) return inside(y1) ? `M${x1} ${y1}H${x2}` : "";
    const from = Math.max(y1, top);
    const to = Math.min(y2, bottom);
    return [
        inside(y1) ? `M${x1} ${y1}H${xm}` : "",
        from < to ? `M${xm} ${from}V${to}` : "",
        inside(y2) ? `M${xm} ${y2}H${x2}` : "",
    ].join("");
}

/** 描く範囲。`scale` は、木の座標 1 が画面の何 px か。 */
export function drawnArea(element: HTMLElement, scale: number): GraphArea {
    const snap = (value: number) => Math.floor(value / AREA_STEP) * AREA_STEP;
    const left = Math.max(0, snap(element.scrollLeft / scale - CULL_MARGIN));
    const top = Math.max(0, snap(element.scrollTop / scale - CULL_MARGIN));
    return {
        left,
        top,
        width:
            snap((element.scrollLeft + element.clientWidth) / scale + CULL_MARGIN) +
            AREA_STEP -
            left,
        height:
            snap((element.scrollTop + element.clientHeight) / scale + CULL_MARGIN) +
            AREA_STEP -
            top,
    };
}

export const isSameArea = (a: GraphArea, b: GraphArea) =>
    a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/** ホイールの 1 目盛り（行・ページ単位で届く端末もある）を px にそろえる。 */
export function wheelPixels(event: WheelEvent, delta: number, page: number) {
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return delta * WHEEL_LINE_PX;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return delta * page;
    return delta;
}

/** Ctrl＋ホイールで拡大率に掛ける倍率。 */
export const wheelZoom = (event: WheelEvent, page: number) =>
    Math.exp(-wheelPixels(event, event.deltaY, page) * WHEEL_ZOOM_RATE);

/** 手の箱の無い所をマウスで引くと、木をつかんで動かす（タッチは指で送れるので、ブラウザに任せる）。 */
export function useGraphPan(onStart: () => void) {
    const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
    const [panning, setPanning] = useState(false);
    function end() {
        pan.current = null;
        setPanning(false);
    }
    return {
        panning,
        handlers: {
            onPointerDown(event: PointerEvent<HTMLElement>) {
                const element = event.currentTarget;
                if (event.pointerType !== "mouse" || event.button !== 0) return;
                // スクロールバーの上と、手・開閉の丸は引いて動かす対象にしない。
                const box = element.getBoundingClientRect();
                if (
                    event.clientX - box.left - element.clientLeft >= element.clientWidth ||
                    event.clientY - box.top - element.clientTop >= element.clientHeight
                )
                    return;
                if (event.target instanceof Element && event.target.closest("button")) return;
                event.preventDefault();
                onStart();
                element.setPointerCapture(event.pointerId);
                pan.current = {
                    x: event.clientX,
                    y: event.clientY,
                    left: element.scrollLeft,
                    top: element.scrollTop,
                };
                setPanning(true);
            },
            onPointerMove(event: PointerEvent<HTMLElement>) {
                const start = pan.current;
                if (!start) return;
                event.currentTarget.scrollLeft = start.left - (event.clientX - start.x);
                event.currentTarget.scrollTop = start.top - (event.clientY - start.y);
            },
            onPointerUp: end,
            onPointerCancel: end,
        },
    };
}

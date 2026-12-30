/**
 * 評価値グラフコンポーネント
 *
 * 横軸に手数、縦軸に評価値を表示する折れ線グラフ
 * 評価値の範囲に応じて自動スケール
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { MouseEvent, PointerEvent, ReactElement } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Card } from "../../card";
import { type EvalHistory, mateScoreSide } from "../utils/kifFormat";

interface EvalGraphProps {
    /** 評価値の履歴 */
    evalHistory: EvalHistory[];
    /** 現在の手数（マーカー表示用） */
    currentPly: number;
    /** コンパクト表示（スマホ用） */
    compact?: boolean;
    /** グラフの高さ（px） */
    height?: number;
    /** クリック時のコールバック（既存の拡大表示用） */
    onClick?: () => void;
    /** 手数選択時のコールバック */
    onPlySelect?: (ply: number) => void;
    /**
     * グラフをなぞって手数を選べるようにする（コンパクト表示で `onPlySelect` だけを渡したとき）。
     * 指では狙った 1 手を押せないので、スマホではなぞりながら局面を送る。
     */
    scrubbable?: boolean;
    /** グラフに重ねる印（研究ノートの悪手・疑問手）。コンパクト表示でだけ描く。 */
    markers?: readonly EvalGraphMarker[];
    /** 主の線と同じ目盛りで重ねる色付きの実線。 */
    additionalHistories?: readonly {
        key: string;
        color: string;
        history: readonly EvalHistory[];
    }[];
    /** 比較中の AI に合わせる主の実線の色。 */
    primaryColor?: string;
    /**
     * 主の線の下に、細い破線で重ねる別の評価値の列（`evalHistory` と同じ手順・同じ長さ）。
     * 縦軸は両方の値から決める。コンパクト表示でだけ描く。
     */
    secondaryHistory?: readonly EvalHistory[];
    /** 印を押したときのコールバック。省略時は印を押せない（見た目だけ）。 */
    onMarkerSelect?: (marker: EvalGraphMarker) => void;
    /** 凡例で `secondaryHistory` の破線に付ける名前。省略時は破線を凡例に出さない。 */
    secondaryLabel?: string;
    /** 凡例で先手・後手の線に付ける名前。省略時は「先手の手」「後手の手」。 */
    moverLabels?: Partial<Record<"sente" | "gote", string>>;
}

/** 評価値グラフに重ねる印。 */
export interface EvalGraphMarker {
    /** `evalHistory` の添字（0 = 開始局面）。 */
    ply: number;
    /** 印の種類。色だけでなく形でも見分けられるようにしている。 */
    tone: "blunder" | "dubious";
    /** 読み上げ・ツールチップ用の説明（例: `42手目 悪手`）。 */
    label: string;
    /** `secondary` なら、`secondaryHistory` の線の上に置く（印の元になった評価値の線に載せる）。 */
    series?: "primary" | "secondary";
}

const MARKER_CLASS: Record<EvalGraphMarker["tone"], string> = {
    blunder: "rounded-full bg-study-blunder ring-2 ring-background",
    dubious: "rounded-full border border-study-dubious bg-background",
};

/** 疑問手は悪手より小さく描き、悪手を先に目に入れる。 */
const MARKER_SIZE_CLASS: Record<EvalGraphMarker["tone"], string> = {
    blunder: "h-2.5 w-2.5",
    dubious: "h-2 w-2",
};

/**
 * 縦軸の端にできる最大の評価値。これより大きい値と詰みは、上端・下端に張り付けて描く
 * （詰みや 31998 のような値で、ほかの手の動きが潰れないように）。
 */
export const EVAL_GRAPH_AXIS_MAX = 3000;

/** 縦軸の端の候補。描いている評価値の最大が収まる最小のものを使う（値の幅に合わせて伸び縮みさせる）。 */
const EVAL_GRAPH_SCALES = [300, 500, 800, 1000, 1500, 2000, EVAL_GRAPH_AXIS_MAX] as const;

/**
 * 端の半分にも数字を書くのに要る、目盛りの間隔（px）。text-xs は 14px あれば重ならないが、
 * 低いグラフで 5 段に詰めると数字の列が線より目立つ。
 */
const EVAL_GRAPH_HALF_TICK_MIN_GAP = 20;

/**
 * 描いている評価値の列から、縦軸の端の評価値を決める。詰みと `EVAL_GRAPH_AXIS_MAX` を超える値は
 * 端に張り付けるので、幅の計算には入れない（超える値は端の値として数える）。
 */
export function computeEvalGraphScale(histories: readonly (readonly EvalHistory[])[]): number {
    let maxAbs = 0;
    for (const history of histories) {
        for (const entry of history) {
            if (entry.evalCp === null || entry.evalCp === undefined) continue;
            maxAbs = Math.max(maxAbs, Math.abs(entry.evalCp));
        }
    }
    // 端に線が貼り付かないよう 1 割の余白を取る。
    const target = maxAbs * 1.1;
    return EVAL_GRAPH_SCALES.find((scale) => scale >= target) ?? EVAL_GRAPH_AXIS_MAX;
}

/**
 * 評価値の縦の位置を -1〜+1 で返す（+1 = 上端 = 先手よし）。値の無い局面は null。
 * `scaleMax` を端とする線形で、超える値と詰みは ±1 に張り付ける。
 */
export function evalGraphPosition(
    evalCp: number | null | undefined,
    evalMate: number | null | undefined,
    scaleMax: number,
): number | null {
    if (evalMate !== undefined && evalMate !== null) {
        return mateScoreSide(evalMate) === "sente" ? 1 : -1;
    }
    if (evalCp === undefined || evalCp === null) return null;
    return Math.max(-1, Math.min(1, evalCp / scaleMax));
}

/**
 * 中心から端までが `halfHeight` px のグラフに数字を書く目盛り（正の側だけ。0 は常に書く）。
 * 端の値は必ず書き、その半分は文字が重ならないときだけ書く。
 */
export function evalGraphTicks(scaleMax: number, halfHeight: number): number[] {
    return halfHeight / 2 >= EVAL_GRAPH_HALF_TICK_MIN_GAP ? [scaleMax / 2, scaleMax] : [scaleMax];
}

// 手送りや途中経過で配列が作り直されても、変化した点だけ座標を計算する。
// グラフごとに直近の 1 系列だけ保持し、尺度や手数が変わったら全点を更新する。
function createGraphPoints() {
    let points: { cp: number | null; mate: number | null; value: string }[] = [];
    let lastHeight = -1;
    let lastScale = -1;
    let lastLength = -1;
    let lastTop = -1;
    return (
        history: readonly EvalHistory[],
        length: number,
        height: number,
        scale: number,
        top: number,
    ) => {
        if (
            height !== lastHeight ||
            scale !== lastScale ||
            length !== lastLength ||
            top !== lastTop
        ) {
            lastTop = top;
            points = [];
            lastHeight = height;
            lastScale = scale;
            lastLength = length;
        }
        points.length = history.length;
        const maxPly = Math.max(length - 1, 1);
        return (entry: EvalHistory, index: number) => {
            const cached = points[index];
            if (cached && cached.cp === entry.evalCp && cached.mate === entry.evalMate)
                return cached.value;
            const x = (index / maxPly) * 100;
            const y = top + evalToY(entry.evalCp, entry.evalMate, height, scale);
            const value = `${x},${y}`;
            points[index] = { cp: entry.evalCp, mate: entry.evalMate, value };
            return value;
        };
    };
}

/** 評価値を Y 座標に変換する。値の無い局面は中央。 */
function evalToY(
    evalCp: number | null | undefined,
    evalMate: number | null | undefined,
    height: number,
    scaleMax: number,
): number {
    const center = height / 2;
    const margin = 4;
    const position = evalGraphPosition(evalCp, evalMate, scaleMax) ?? 0;
    return center - position * (center - margin);
}

interface LegendItem {
    key: string;
    swatch: ReactElement;
    label: string;
}

/** 手数の目盛り。`fraction` は横の位置（0 = 左端、1 = 右端）。 */
interface PlyTick {
    key: number;
    label: string;
    fraction: number;
}

/** 凡例の項目の間と、凡例と途中の手数の間（px、gap-2）。 */
const LEGEND_GAP = 8;

/** 凡例と終わりの手数の間（px）。狭いと最後の項目と手数が 1 つの文字列に見える。 */
const LEGEND_END_GAP = 16;

interface PlyLegendLayout {
    /** 凡例が始めと終わりの手数の間に入らず、行を凡例だけに使う。 */
    legendOnly: boolean;
    /** 凡例だけにしても入らない（中央に寄せると両端が切れるので、左から並べる）。 */
    overflow: boolean;
    /** 凡例の右端から行の右端までの幅（px、終わりの手数と間）。 */
    legendRight: number;
    /** 凡例と重なるので隠す目盛り（`PlyTick.key`）。 */
    hiddenTicks: ReadonlySet<number>;
}

const INITIAL_LEGEND_LAYOUT: PlyLegendLayout = {
    legendOnly: false,
    overflow: false,
    legendRight: 0,
    hiddenTicks: new Set(),
};

/**
 * 手数の行。凡例は終わりの手数の左に置き、凡例と重なる途中の手数だけを隠す。始めと終わりの手数とも
 * 並べきれない幅では、手数を消して行を凡例に譲る（どちらでも 1 行で、グラフの欄の高さは変えない）。
 */
function PlyLegendRow({
    ticks,
    items,
    indent,
}: {
    ticks: readonly PlyTick[];
    items: readonly LegendItem[];
    /** 手数をグラフの左端に揃えるための字下げ（px、縦軸の目盛りの幅）。 */
    indent: number;
}): ReactElement {
    const rowRef = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState<PlyLegendLayout>(INITIAL_LEGEND_LAYOUT);
    const hasLegend = items.length > 0;
    // 解析値の更新では配列が毎回作り直される。目盛りの位置・文言・凡例が同じなら
    // 同期測定をやり直さず、既存の ResizeObserver で幅の変化だけを追う。
    const layoutKey = JSON.stringify([ticks, items.map((item) => [item.key, item.label])]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: ticks の全フィールドを layoutKey で比較する。
    useLayoutEffect(() => {
        const row = rowRef.current;
        const container = row?.parentElement;
        if (!row || !container) return;
        // 手数を消すと行の幅が変わるので、外側の中身の幅から、手数と並べたときの行の幅を求めて比べる。
        // 隠した目盛りも `invisible` で幅を持ったままにして、測る値が切り替えで変わらないようにする。
        const update = () => {
            const style = getComputedStyle(container);
            const available =
                container.clientWidth -
                Number.parseFloat(style.paddingLeft) -
                Number.parseFloat(style.paddingRight);
            const rowWidth = available - indent;
            const itemWidths = Array.from(
                row.querySelectorAll<HTMLElement>("[data-legend-item]"),
                (element) => element.offsetWidth,
            );
            const legendWidth =
                itemWidths.length === 0
                    ? 0
                    : itemWidths.reduce((sum, width) => sum + width, 0) +
                      LEGEND_GAP * (itemWidths.length - 1);
            const tickWidths = Array.from(
                row.querySelectorAll<HTMLElement>("[data-ply-tick]"),
                (element) => element.offsetWidth,
            );
            const startWidth = tickWidths[0] ?? 0;
            const endWidth = tickWidths.at(-1) ?? 0;
            const legendOnly =
                legendWidth > 0 &&
                legendWidth + startWidth + endWidth + LEGEND_GAP + LEGEND_END_GAP > rowWidth;
            const legendRight = endWidth + LEGEND_END_GAP;
            const legendLeft = rowWidth - legendRight - legendWidth;
            const hiddenTicks = new Set<number>();
            ticks.forEach((tick, index) => {
                if (legendOnly) {
                    hiddenTicks.add(tick.key);
                    return;
                }
                if (legendWidth === 0 || index === 0 || index === ticks.length - 1) return;
                const width = tickWidths[index] ?? 0;
                const right = tick.fraction * rowWidth + (1 - tick.fraction) * width;
                if (right + LEGEND_GAP > legendLeft) hiddenTicks.add(tick.key);
            });
            const next: PlyLegendLayout = {
                legendOnly,
                overflow: legendOnly && legendWidth > available,
                legendRight,
                hiddenTicks,
            };
            setLayout((prev) =>
                prev.legendOnly === next.legendOnly &&
                prev.overflow === next.overflow &&
                prev.legendRight === next.legendRight &&
                prev.hiddenTicks.size === next.hiddenTicks.size &&
                [...next.hiddenTicks].every((key) => prev.hiddenTicks.has(key))
                    ? prev
                    : next,
            );
        };
        update();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(update);
        observer.observe(container);
        // 凡例の項目が変わったら（印が付いた、名前が変わった）、凡例の幅から測り直す。
        const legend = hasLegend ? row.querySelector("ul") : null;
        if (legend) observer.observe(legend);
        return () => observer.disconnect();
    }, [layoutKey, indent, hasLegend]);
    return (
        <div
            ref={rowRef}
            className="relative mt-0.5 h-4 text-xs leading-4 text-wafuu-sumi-light"
            style={{ marginLeft: layout.legendOnly ? 0 : indent }}
        >
            {ticks.map((tick) => (
                <span
                    key={tick.key}
                    data-ply-tick
                    className={cn(
                        "absolute top-0 whitespace-nowrap font-mono tabular-nums",
                        layout.hiddenTicks.has(tick.key) && "invisible",
                    )}
                    style={{
                        left: `${tick.fraction * 100}%`,
                        transform: `translateX(-${tick.fraction * 100}%)`,
                    }}
                >
                    {tick.label}
                </span>
            ))}
            {hasLegend && (
                <ul
                    aria-label={t("match.evalGraph.legendLabel")}
                    className={cn(
                        "absolute top-0 m-0 flex list-none items-center gap-x-2 overflow-hidden p-0",
                        layout.legendOnly &&
                            cn("inset-x-0", layout.overflow ? "justify-start" : "justify-center"),
                    )}
                    style={layout.legendOnly ? undefined : { right: layout.legendRight }}
                >
                    {items.map((item) => (
                        <li
                            key={item.key}
                            data-legend-item
                            className="flex shrink-0 items-center gap-1 whitespace-nowrap"
                        >
                            <span aria-hidden="true" className="flex h-2.5 items-center">
                                {item.swatch}
                            </span>
                            {item.label}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/**
 * 評価値グラフ
 */
export function EvalGraph({
    evalHistory,
    currentPly,
    compact = false,
    height: customHeight,
    onClick,
    onPlySelect,
    scrubbable = false,
    markers,
    onMarkerSelect,
    secondaryHistory,
    additionalHistories = [],
    primaryColor,
    secondaryLabel,
    moverLabels,
}: EvalGraphProps): ReactElement {
    const height = customHeight ?? (compact ? 60 : 80);
    const padding = { top: 4, bottom: 4, left: 0, right: 0 };
    const graphHeight = height - padding.top - padding.bottom;
    const graphContainerRef = useRef<HTMLElement>(null);
    const scrubPointerIdRef = useRef<number | null>(null);

    // 横位置から手数を計算して選ぶ
    const selectPlyAt = (clientX: number) => {
        if (!onPlySelect || evalHistory.length <= 1) return;

        const container = graphContainerRef.current;
        if (!container) return;

        const rect = container.getBoundingClientRect();
        if (rect.width <= 0) return;
        const x = clientX - rect.left;

        const maxPly = evalHistory.length - 1;
        const clickedPly = Math.round((x / rect.width) * maxPly);
        const clampedPly = Math.max(0, Math.min(maxPly, clickedPly));

        onPlySelect(clampedPly);
    };

    const handleGraphClick = (e: MouseEvent<HTMLDivElement | HTMLButtonElement>) => {
        // キーボード（Enter / Space）からの click は位置を持たない（左端 = 開始局面へ飛んでしまう）。
        if (e.detail === 0) return;
        selectPlyAt(e.clientX);
    };

    // なぞって選ぶ（scrubbable のとき）。押している間、その指の位置の手数を選び続ける。
    // 受け付けるのは最初の 1 本の指（マウスは主ボタン）だけ。
    const endScrub = (e: PointerEvent<HTMLButtonElement>) => {
        if (scrubPointerIdRef.current === e.pointerId) scrubPointerIdRef.current = null;
    };
    const scrubHandlers = scrubbable
        ? {
              onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
                  if (e.button !== 0 || scrubPointerIdRef.current !== null) return;
                  scrubPointerIdRef.current = e.pointerId;
                  // 指がグラフの外へ出ても追い続ける（対応していない環境では、外へ出たら止まるだけ）。
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  selectPlyAt(e.clientX);
              },
              onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
                  if (scrubPointerIdRef.current !== e.pointerId) return;
                  selectPlyAt(e.clientX);
              },
              onPointerUp: endScrub,
              onPointerCancel: endScrub,
              onLostPointerCapture: endScrub,
          }
        : undefined;

    // 縦軸は描いている全部の線の値の幅に合わせる。
    const scaleMax = computeEvalGraphScale([
        evalHistory,
        secondaryHistory ?? [],
        ...additionalHistories.map((series) => series.history),
    ]);

    // 重ねる線は手番で色を分けず、値の無い手で切る（途中まで解析した列でも、解析した区間だけ描く）。
    const segmentsFor = (history: readonly EvalHistory[]) => {
        const maxPly = Math.max(evalHistory.length - 1, 1);
        const segments: string[][] = [];
        let current: string[] = [];
        history.forEach((entry, index) => {
            if (entry.evalCp === null && entry.evalMate === null) {
                if (current.length > 0) segments.push(current);
                current = [];
                return;
            }
            const x = (index / maxPly) * 100;
            const y = padding.top + evalToY(entry.evalCp, entry.evalMate, graphHeight, scaleMax);
            current.push(`${x},${y}`);
        });
        if (current.length > 0) segments.push(current);
        return segments;
    };
    const secondarySegments = segmentsFor(secondaryHistory ?? []);
    const additionalSegments = additionalHistories.map((series) => ({
        ...series,
        segments: segmentsFor(series.history),
    }));
    const additionalLines = additionalSegments.map((series) => (
        <g
            key={series.key}
            data-series={series.key}
            fill="none"
            stroke={series.color}
            strokeWidth="2"
            strokeLinecap="round"
        >
            {series.segments
                .filter((segment) => segment.length > 1)
                .map((segment) => (
                    <polyline
                        key={segment[0]}
                        points={segment.join(" ")}
                        vectorEffect="non-scaling-stroke"
                    />
                ))}
        </g>
    ));

    const [primaryPoints] = useState(createGraphPoints);
    const pointAt = primaryPoints(
        evalHistory,
        evalHistory.length,
        graphHeight,
        scaleMax,
        padding.top,
    );
    // ポイントの計算（先手・後手を分離して別々のセグメントを生成）
    // viewBox="0 0 100 height" なので x は 0-100 の数値、y はピクセル値
    const { senteSegments, goteSegments } = (() => {
        if (evalHistory.length === 0) return { senteSegments: [], goteSegments: [] };

        const sente: string[][] = [];
        const gote: string[][] = [];
        let currentSenteSegment: string[] = [];
        let currentGoteSegment: string[] = [];

        evalHistory.forEach((entry, index) => {
            const hasValue = entry.evalCp !== null || entry.evalMate !== null;
            // ply=0は初期局面（評価値0）、ply奇数は先手の手、ply偶数は後手の手
            const isSenteMove =
                entry.mover !== undefined ? entry.mover === "sente" : entry.ply % 2 === 1;

            if (hasValue) {
                const point = pointAt(entry, index);

                if (index === 0) {
                    // 初期局面（ply=0）は両方に追加
                    currentSenteSegment.push(point);
                    currentGoteSegment.push(point);
                } else if (isSenteMove) {
                    currentSenteSegment.push(point);
                } else {
                    currentGoteSegment.push(point);
                }
            } else {
                // null値で区切り
                if (index === 0 || isSenteMove) {
                    if (currentSenteSegment.length > 0) {
                        sente.push(currentSenteSegment);
                        currentSenteSegment = [];
                    }
                }
                if (index === 0 || !isSenteMove) {
                    if (currentGoteSegment.length > 0) {
                        gote.push(currentGoteSegment);
                        currentGoteSegment = [];
                    }
                }
            }
        });

        // 最後のセグメントを追加
        if (currentSenteSegment.length > 0) {
            sente.push(currentSenteSegment);
        }
        if (currentGoteSegment.length > 0) {
            gote.push(currentGoteSegment);
        }

        return { senteSegments: sente, goteSegments: gote };
    })();

    // 1 点だけの区間は、現在位置の縦線（同じ x に重なることが多い）に隠れないよう、線より後に点を描く。
    const isolatedDots = [
        ...additionalSegments.flatMap(({ key, color, segments }) =>
            segments
                .filter((segment) => segment.length === 1)
                .map((segment) => ({ point: segment[0], color, key })),
        ),
        ...secondarySegments
            .filter((segment) => segment.length === 1)
            .map((segment) => ({
                point: segment[0],
                color: "hsl(var(--muted-foreground))",
                key: "secondary",
            })),
        ...senteSegments
            .filter((segment) => segment.length === 1)
            .map((segment) => ({
                point: segment[0],
                color: primaryColor ?? "hsl(var(--wafuu-shu))",
                key: "sente",
            })),
        ...goteSegments
            .filter((segment) => segment.length === 1)
            .map((segment) => ({
                point: segment[0],
                color: primaryColor ?? "hsl(var(--wafuu-ai))",
                key: "gote",
            })),
    ].map(({ point, color, key }) => (
        <polyline
            key={`dot-${key}-${point}`}
            data-isolated-point={key}
            points={`${point} ${point}`}
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
        />
    ));

    // 現在位置のマーカー
    const currentMarker = (() => {
        if (currentPly < 0 || currentPly >= evalHistory.length) return null;

        const maxPly = Math.max(evalHistory.length - 1, 1);
        const entry = evalHistory[currentPly];
        const x = (currentPly / maxPly) * 100;
        const y = padding.top + evalToY(entry?.evalCp, entry?.evalMate, graphHeight, scaleMax);

        return { x, y };
    })();

    // Y軸の目盛り（棋譜の評価値と同じく、センチポーンをそのまま出す）。
    const halfGraphHeight = graphHeight / 2 - 4;
    const ticks = evalGraphTicks(scaleMax, halfGraphHeight);
    const yAxisLabels = [
        ...[...ticks].reverse().map((value) => ({ value: `+${value}`, cp: value })),
        { value: "0", cp: 0 },
        ...ticks.map((value) => ({ value: `-${value}`, cp: -value })),
    ].map((label) => ({
        ...label,
        position: padding.top + evalToY(label.cp, null, graphHeight, scaleMax),
    }));
    // 端の半分は、目盛りの文字が無くても補助線を引く。
    const gridLines = [
        ...yAxisLabels,
        ...[scaleMax / 2, -scaleMax / 2]
            .filter((cp) => !yAxisLabels.some((label) => label.cp === cp))
            .map((cp) => ({
                value: String(cp),
                cp,
                position: padding.top + evalToY(cp, null, graphHeight, scaleMax),
            })),
    ];

    // X軸の目盛り（手数）
    const xAxisLabels = (() => {
        const maxPly = Math.max(evalHistory.length - 1, 1);
        if (maxPly <= 10) {
            return [0, maxPly];
        }
        if (maxPly <= 50) {
            const mid = Math.round(maxPly / 2);
            return [0, mid, maxPly];
        }
        // 50手以上の場合は4分割
        const quarter = Math.round(maxPly / 4);
        return [0, quarter, quarter * 2, quarter * 3, maxPly];
    })();

    const plyTicks: PlyTick[] = xAxisLabels.map((ply) => ({
        key: ply,
        label: t("match.evalGraph.plyLabel", { count: ply }),
        fraction: ply / Math.max(evalHistory.length - 1, 1),
    }));

    // 凡例。描いている線と印だけを出す。色の見本は線の色、印の見本は印そのもの。
    const drawnMarkerTones = new Set(
        (markers ?? [])
            .filter((marker) => marker.ply >= 0 && marker.ply < evalHistory.length)
            .map((marker) => marker.tone),
    );
    // 開始局面の点は先手・後手の両方の線に入るので、指した手に値があるかで見る。
    const hasMoverPoints = (side: "sente" | "gote") =>
        evalHistory.some(
            (entry, index) =>
                index > 0 &&
                (entry.evalCp !== null || entry.evalMate !== null) &&
                (entry.mover ?? (entry.ply % 2 === 1 ? "sente" : "gote")) === side,
        );
    const legendItems: LegendItem[] = [
        ...(primaryColor === undefined && hasMoverPoints("sente")
            ? [
                  {
                      key: "sente",
                      swatch: <span className="h-0.5 w-3 bg-wafuu-shu" />,
                      label: moverLabels?.sente ?? t("match.evalGraph.legendSente"),
                  },
              ]
            : []),
        ...(primaryColor === undefined && hasMoverPoints("gote")
            ? [
                  {
                      key: "gote",
                      swatch: <span className="h-0.5 w-3 bg-wafuu-ai" />,
                      label: moverLabels?.gote ?? t("match.evalGraph.legendGote"),
                  },
              ]
            : []),
        ...(secondaryLabel !== undefined && secondarySegments.length > 0
            ? [
                  {
                      key: "secondary",
                      swatch: (
                          <span className="w-3 border-t-[1.5px] border-dashed border-wafuu-sumi-light" />
                      ),
                      label: secondaryLabel,
                  },
              ]
            : []),
        ...(["blunder", "dubious"] as const)
            .filter((tone) => drawnMarkerTones.has(tone))
            .map((tone) => ({
                key: tone,
                swatch: (
                    <span className={cn("block", MARKER_SIZE_CLASS[tone], MARKER_CLASS[tone])} />
                ),
                label:
                    tone === "blunder"
                        ? t("match.evalGraph.legendBlunder")
                        : t("match.evalGraph.legendDubious"),
            })),
    ];
    const endPlyLabel = t("match.evalGraph.plyLabel", {
        count: Math.max(evalHistory.length - 1, 0),
    });

    if (compact) {
        // コンパクト表示用のSVGコンテンツ
        const compactSvg = (
            <svg
                width="100%"
                height={height}
                className="block"
                viewBox={`0 0 100 ${height}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={t("match.evalGraph.graphLabel")}
            >
                {/* 水平グリッド線 */}
                {gridLines.map((label) => (
                    <line
                        key={`grid-${label.value}`}
                        x1="0%"
                        y1={label.position}
                        x2="100%"
                        y2={label.position}
                        // 0 は形勢の分かれ目なので、薄い補助線と見分けられるよう墨色にする。
                        stroke={
                            label.value === "0" ? "hsl(var(--wafuu-sumi))" : "hsl(var(--border))"
                        }
                        strokeWidth={label.value === "0" ? "1" : "0.5"}
                        vectorEffect="non-scaling-stroke"
                        strokeDasharray={label.value === "0" ? "none" : "2,2"}
                    />
                ))}

                {secondarySegments
                    .filter((segment) => segment.length > 1)
                    .map((segment) => (
                        <polyline
                            key={`secondary-${segment[0]}`}
                            data-series="secondary"
                            points={segment.join(" ")}
                            strokeLinecap="round"
                            fill="none"
                            stroke="hsl(var(--muted-foreground))"
                            strokeOpacity="0.7"
                            strokeWidth="1.5"
                            strokeDasharray="4,3"
                            vectorEffect="non-scaling-stroke"
                        />
                    ))}

                {additionalLines}
                {/* 評価値ライン（先手：朱色） */}
                {senteSegments
                    .filter((segment) => segment.length > 1)
                    .map((segment) => (
                        <polyline
                            key={`sente-${segment[0]}`}
                            points={segment.join(" ")}
                            strokeLinecap="round"
                            fill="none"
                            stroke={primaryColor ?? "hsl(var(--wafuu-shu))"}
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                        />
                    ))}

                {/* 評価値ライン（後手：藍色） */}
                {goteSegments
                    .filter((segment) => segment.length > 1)
                    .map((segment) => (
                        <polyline
                            key={`gote-${segment[0]}`}
                            points={segment.join(" ")}
                            strokeLinecap="round"
                            fill="none"
                            stroke={primaryColor ?? "hsl(var(--wafuu-ai))"}
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                        />
                    ))}

                {/* 現在位置マーカー（縦線）。金は明地でコントラストが弱いため、
                    下層に墨のアウトラインを敷いて両テーマで視認性を確保する */}
                {currentMarker && (
                    <g data-current-position>
                        <line
                            x1={currentMarker.x}
                            y1={padding.top}
                            x2={currentMarker.x}
                            y2={padding.top + graphHeight}
                            stroke="hsl(var(--wafuu-sumi))"
                            strokeWidth="4"
                            vectorEffect="non-scaling-stroke"
                        />
                        <line
                            x1={currentMarker.x}
                            y1={padding.top}
                            x2={currentMarker.x}
                            y2={padding.top + graphHeight}
                            stroke="hsl(var(--wafuu-kin))"
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                        />
                    </g>
                )}
                {isolatedDots}
            </svg>
        );

        // コンパクト表示の内部コンテンツ
        const compactContent = (
            <>
                {/* Y軸ラベル */}
                {yAxisLabels.map((label) => (
                    <span
                        key={label.value}
                        className="absolute left-0 font-mono text-xs text-wafuu-sumi-light tabular-nums -translate-y-1/2 w-10 text-right pr-1.5"
                        style={{ top: label.position }}
                    >
                        {label.value}
                    </span>
                ))}

                {/* グラフ本体 */}
                {/* onClickがある場合は拡大を優先（手数選択は拡大後のモーダルで） */}
                {/* onPlySelectのみの場合は手数選択 */}
                {onClick ? (
                    <button
                        ref={(el) => {
                            (
                                graphContainerRef as React.MutableRefObject<HTMLElement | null>
                            ).current = el;
                        }}
                        type="button"
                        className="ml-10 bg-transparent border-0 p-0 block text-left w-[calc(100%-40px)] cursor-pointer"
                        style={{ height }}
                        onClick={onClick}
                        aria-label={t("match.evalGraph.expandButton")}
                        title={t("match.evalGraph.expandHint")}
                    >
                        {compactSvg}
                    </button>
                ) : onPlySelect ? (
                    <button
                        ref={(el) => {
                            (
                                graphContainerRef as React.MutableRefObject<HTMLElement | null>
                            ).current = el;
                        }}
                        type="button"
                        className={cn(
                            "ml-10 bg-transparent border-0 p-0 block text-left w-[calc(100%-40px)] cursor-crosshair",
                            scrubbable && "touch-none",
                        )}
                        style={{ height }}
                        onClick={handleGraphClick}
                        {...scrubHandlers}
                        aria-label={
                            scrubbable
                                ? t("match.evalGraph.touchNavigationHint")
                                : t("match.evalGraph.mouseNavigationHint")
                        }
                    >
                        {compactSvg}
                    </button>
                ) : (
                    <div
                        ref={(el) => {
                            (
                                graphContainerRef as React.MutableRefObject<HTMLElement | null>
                            ).current = el;
                        }}
                        className="ml-10"
                        style={{ height }}
                    >
                        {compactSvg}
                    </div>
                )}

                {/* X軸ラベル（手数）と凡例 */}
                <PlyLegendRow ticks={plyTicks} items={legendItems} indent={40} />
            </>
        );

        // 印（研究ノートの悪手など）。SVG は横に引き伸ばして描くので、形が歪まないよう HTML で重ねる。
        const maxPlyForMarkers = Math.max(evalHistory.length - 1, 1);
        const markerOverlay =
            markers && markers.length > 0 ? (
                <div
                    className="pointer-events-none absolute left-10 right-0 top-0"
                    style={{ height }}
                >
                    {markers
                        .filter((marker) => marker.ply >= 0 && marker.ply < evalHistory.length)
                        .map((marker) => {
                            const entry =
                                marker.series === "secondary" && secondaryHistory
                                    ? secondaryHistory[marker.ply]
                                    : evalHistory[marker.ply];
                            const style = {
                                left: `${(marker.ply / maxPlyForMarkers) * 100}%`,
                                top:
                                    padding.top +
                                    evalToY(entry?.evalCp, entry?.evalMate, graphHeight, scaleMax),
                            };
                            const shapeClass = cn(
                                "block",
                                MARKER_SIZE_CLASS[marker.tone],
                                MARKER_CLASS[marker.tone],
                            );
                            const key = `${marker.tone}-${marker.ply}`;
                            return onMarkerSelect ? (
                                <button
                                    key={key}
                                    type="button"
                                    className="pointer-events-auto absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
                                    style={style}
                                    onClick={() => onMarkerSelect(marker)}
                                    aria-label={t("match.evalGraph.jumpToMarkerLabel", {
                                        label: marker.label,
                                    })}
                                    title={marker.label}
                                >
                                    <span className={shapeClass} />
                                </button>
                            ) : (
                                <span
                                    key={key}
                                    className="absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                                    style={style}
                                    title={marker.label}
                                >
                                    <span className={shapeClass} />
                                </span>
                            );
                        })}
                </div>
            ) : null;

        // グラフ本体にボタンがあるので、外側は常にdiv
        return (
            <div className="relative w-full">
                {compactContent}
                {markerOverlay}
            </div>
        );
    }

    // 通常表示

    // SVGグラフコンテンツ
    const graphSvg = (
        <svg
            width="100%"
            height={height}
            className="block"
            viewBox={`0 0 100 ${height}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={t("match.evalGraph.graphLabel")}
        >
            {/* 背景グリッド */}
            {gridLines
                .filter((label) => label.cp !== 0)
                .map((label) => (
                    <line
                        key={`grid-${label.value}`}
                        x1="0%"
                        y1={label.position}
                        x2="100%"
                        y2={label.position}
                        stroke="hsl(var(--border))"
                        strokeWidth="0.5"
                        vectorEffect="non-scaling-stroke"
                        strokeDasharray="2,2"
                    />
                ))}

            {/* 中央線（0評価） */}
            <line
                x1="0%"
                y1={padding.top + graphHeight / 2}
                x2="100%"
                y2={padding.top + graphHeight / 2}
                stroke="hsl(var(--wafuu-sumi))"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
            />

            {additionalLines}
            {/* 評価値ライン（先手：朱色） */}
            {senteSegments
                .filter((segment) => segment.length > 1)
                .map((segment) => (
                    <polyline
                        key={`sente-${segment[0]}`}
                        points={segment.join(" ")}
                        strokeLinecap="round"
                        fill="none"
                        stroke={primaryColor ?? "hsl(var(--wafuu-shu))"}
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                    />
                ))}

            {/* 評価値ライン（後手：藍色） */}
            {goteSegments
                .filter((segment) => segment.length > 1)
                .map((segment) => (
                    <polyline
                        key={`gote-${segment[0]}`}
                        points={segment.join(" ")}
                        strokeLinecap="round"
                        fill="none"
                        stroke={primaryColor ?? "hsl(var(--wafuu-ai))"}
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                    />
                ))}

            {/* 現在位置マーカー（縦線）。金は明地でコントラストが弱いため、
                下層に墨のアウトラインを敷いて両テーマで視認性を確保する */}
            {currentMarker && (
                <g data-current-position>
                    <line
                        x1={currentMarker.x}
                        y1={padding.top}
                        x2={currentMarker.x}
                        y2={padding.top + graphHeight}
                        stroke="hsl(var(--wafuu-sumi))"
                        strokeWidth="4"
                        vectorEffect="non-scaling-stroke"
                    />
                    <line
                        x1={currentMarker.x}
                        y1={padding.top}
                        x2={currentMarker.x}
                        y2={padding.top + graphHeight}
                        stroke="hsl(var(--wafuu-kin))"
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                    />
                </g>
            )}
            {isolatedDots}
        </svg>
    );

    // 外側のコンテナ（onClick用）
    const outerContent = (
        <>
            <div className="flex justify-between items-center mb-1.5">
                <span className="font-bold text-sm">{t("match.evalGraph.heading")}</span>
                {/* 拡大ボタン（onPlySelectとonClickの両方がある場合） */}
                {onPlySelect && onClick && (
                    <button
                        type="button"
                        className="p-1 text-wafuu-sumi-light hover:text-wafuu-sumi hover:bg-accent/50 rounded transition-colors"
                        onClick={onClick}
                        aria-label={t("match.evalGraph.expandButton")}
                        title={t("match.evalGraph.expandShortButton")}
                    >
                        <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M15 3h6v6M14 10l6.1-6.1M9 21H3v-6M10 14l-6.1 6.1" />
                        </svg>
                    </button>
                )}
            </div>
            <div className="relative w-full" style={{ height }}>
                {/* 左側ラベル */}
                {yAxisLabels.map((label) => (
                    <span
                        key={label.value}
                        className="absolute font-mono text-xs text-wafuu-sumi-light tabular-nums left-0 -translate-y-1/2"
                        style={{ top: label.position }}
                    >
                        {label.value}
                    </span>
                ))}

                {/* グラフ本体（クリック可能領域） */}
                {onPlySelect ? (
                    <button
                        ref={(el) => {
                            (
                                graphContainerRef as React.MutableRefObject<HTMLElement | null>
                            ).current = el;
                        }}
                        type="button"
                        className="ml-5 bg-transparent border-0 p-0 block text-left w-[calc(100%-20px)] cursor-crosshair"
                        style={{ height }}
                        onClick={handleGraphClick}
                        aria-label={t("match.evalGraph.mouseNavigationHint")}
                    >
                        {graphSvg}
                    </button>
                ) : (
                    <div
                        ref={(el) => {
                            (
                                graphContainerRef as React.MutableRefObject<HTMLElement | null>
                            ).current = el;
                        }}
                        className="ml-5 w-[calc(100%-20px)]"
                        style={{ height }}
                    >
                        {graphSvg}
                    </div>
                )}
            </div>

            {/* 手数表示と凡例 */}
            <PlyLegendRow
                ticks={[
                    { key: 0, label: "0", fraction: 0 },
                    { key: 1, label: endPlyLabel, fraction: 1 },
                ]}
                items={legendItems}
                indent={20}
            />
        </>
    );

    // onPlySelectがある場合は内部にボタンがあるため、外側はdivにする
    // onPlySelectがなくonClickのみの場合は外側をボタンにする
    if (onPlySelect) {
        // 内部にボタンがあるので外側はdiv
        return (
            <Card elevation="floating" className="w-[var(--panel-width)] p-3">
                {outerContent}
            </Card>
        );
    }

    if (onClick) {
        return (
            <Card
                asChild
                elevation="floating"
                className="w-[var(--panel-width)] cursor-pointer p-3 text-left"
            >
                <button
                    type="button"
                    onClick={onClick}
                    aria-label={t("match.evalGraph.expandButton")}
                >
                    {outerContent}
                </button>
            </Card>
        );
    }

    return (
        <Card elevation="floating" className="w-[var(--panel-width)] p-3">
            {outerContent}
        </Card>
    );
}

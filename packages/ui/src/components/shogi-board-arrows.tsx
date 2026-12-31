import type { PieceType } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { CSSProperties, ReactElement } from "react";
import { useState } from "react";
import { getPieceImagePath } from "./shogi-match/utils/constants";

/**
 * 候補手は primary（第一候補）・secondary・faint（第一候補から大きく離れた候補）の順に細く薄くする。
 * review は、指した手の代わりに最善だった手。
 */
export type ShogiBoardArrowEmphasis = "primary" | "secondary" | "faint" | "review";

/** 盤に重ねて示す手（候補手など）。 */
export interface ShogiBoardArrow {
    /** 動かす駒のマス。駒打ちは null。 */
    from: string | null;
    to: string;
    /** 指す側。矢印の色は指す側の色（先手 = 朱、後手 = 藍）。review だけは側によらず最善手の色。 */
    side: "sente" | "gote";
    emphasis: ShogiBoardArrowEmphasis;
    /** 駒打ちのときの駒。行き先に薄く描く。 */
    dropPiece?: PieceType;
    /** 矢印の先に付ける短い札。 */
    label?: string;
    /** 札が無いと別の意味に読める矢印か。札を出せない盤では、矢印も出さない。 */
    needsLabel?: boolean;
}

/** 指した手の判定の印。駒のマスの角に付ける。 */
export interface ShogiBoardVerdictMark {
    square: string;
    verdict: "blunder" | "dubious";
}

export type ShogiBoardMark = ShogiBoardArrow | ShogiBoardVerdictMark;

const FILES = "987654321";
const RANKS = "abcdefghi";

type Point = [number, number];

/** マスの中心（盤の左上を 0、1 マスを 1 とする座標）。読めないマスは null。 */
function centerOf(square: string, flip: boolean): Point | null {
    const column = FILES.indexOf(square[0]);
    const row = RANKS.indexOf(square[1]);
    if (square.length !== 2 || column < 0 || row < 0) return null;
    return flip ? [8 - column + 0.5, 8 - row + 0.5] : [column + 0.5, row + 0.5];
}

const STYLE = {
    primary: { width: 0.24, opacity: 0.8 },
    secondary: { width: 0.15, opacity: 0.45 },
    faint: { width: 0.09, opacity: 0.35 },
    review: { width: 0.17, opacity: 0.85 },
} as const;

/** 後に描くものほど上に重なる。 */
const DRAW_ORDER: readonly ShogiBoardArrowEmphasis[] = ["faint", "secondary", "primary", "review"];

const GLYPH_GAP = 0.18;
/** 矢じりの幅の半分（軸の太さを 1 とする）。 */
const HEAD_HALF = 1.25;

function arrowPath(from: Point, to: Point, width: number): string {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    const ux = dx / length;
    const uy = dy / length;
    const nx = -uy;
    const ny = ux;
    const head = Math.min(width * 2.4, (length - GLYPH_GAP * 2) * 0.6);
    const headHalf = width * HEAD_HALF;
    const half = width / 2;
    // 動かす駒と取る駒の文字を隠しすぎないよう、駒の中心から少し離して描く。
    const sx = from[0] + ux * GLYPH_GAP;
    const sy = from[1] + uy * GLYPH_GAP;
    const tip: Point = [to[0] - ux * GLYPH_GAP, to[1] - uy * GLYPH_GAP];
    const bx = tip[0] - ux * head;
    const by = tip[1] - uy * head;
    const points: Point[] = [
        [sx + nx * half, sy + ny * half],
        [bx + nx * half, by + ny * half],
        [bx + nx * headHalf, by + ny * headHalf],
        tip,
        [bx - nx * headHalf, by - ny * headHalf],
        [bx - nx * half, by - ny * half],
        [sx - nx * half, sy - ny * half],
    ];
    return `M${points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(" L")} Z`;
}

const LABEL_HEIGHT = 0.32;
const LABEL_LINE_EM = 1.1;
const VERDICT_RADIUS = 0.21;

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

/** 札の文字の大きさ。1 マスの 0.243 倍（盤の幅の 2.7%）だが、読める下限を持つ。下限の札が駒を覆う小さな盤では出さない。 */
const LABEL_FONT = { perCell: 0.243, minPx: 11, maxPx: 15 } as const;
/** 大きさを測るまでの 1 マスの px。文字の下限にも上限にも当たらない大きさ。 */
const UNMEASURED_CELL_PX = 48;

/**
 * 札のおおよその大きさ（1 マスを 1 とする）。重なりと盤の端での切れを避けるのに使う。小さな盤では
 * 文字の下限の分だけ、札がマスに比べて大きくなる。
 */
function labelSize(label: string, cellPx: number): { width: number; height: number } {
    const em = clamp(cellPx * LABEL_FONT.perCell, LABEL_FONT.minPx, LABEL_FONT.maxPx) / cellPx;
    const border = 2 / cellPx;
    // 全角 1 字を 1、半角（数字・記号・差のギリシャ文字）を 0.6 として数える。
    const ems = [...label].reduce(
        (sum, char) => sum + (/[\u0020-\u00ff\u0394\u2212]/.test(char) ? 0.6 : 1),
        0,
    );
    return {
        width: (ems + 0.5) * em + border,
        height: Math.max(LABEL_HEIGHT, LABEL_LINE_EM * em + border),
    };
}

interface Box {
    x: number;
    y: number;
    halfWidth: number;
    halfHeight: number;
}

/** 太さのある線分（矢印）が箱に掛かるか。 */
function crossesBox(from: Point, to: Point, thickness: number, box: Box): boolean {
    let enter = 0;
    let leave = 1;
    for (const [start, end, center, half] of [
        [from[0], to[0], box.x, box.halfWidth + thickness],
        [from[1], to[1], box.y, box.halfHeight + thickness],
    ]) {
        const low = center - half - start;
        const high = center + half - start;
        const delta = end - start;
        if (delta === 0) {
            if (low >= 0 || high <= 0) return false;
            continue;
        }
        enter = Math.max(enter, Math.min(low / delta, high / delta));
        leave = Math.min(leave, Math.max(low / delta, high / delta));
    }
    return enter < leave;
}

/**
 * 札の中心を決める。駒の字に重ねないよう、行き先のマスの上下の辺のうち矢印の来ない側の、マスの境の線に
 * またがらせる。盤の枠の側には境の線が無い（中へ寄せると駒の字を隠す）ので、反対の辺で矢印をよけて置く。
 * 先に置いた札・判定の印・矢印と重なるときは、左右にずらす。空きが無い札は出ないので、上に重ねる矢印
 * （最善だった手・第一候補）の札から置く。
 */
function placeLabels(
    arrows: readonly ShogiBoardArrow[],
    flipBoard: boolean,
    occupied: readonly Point[],
    cellPx: number,
): Array<{ arrow: ShogiBoardArrow; label: string; center: Point }> {
    const boxes: Box[] = occupied.map(([x, y]) => ({
        x,
        y,
        halfWidth: VERDICT_RADIUS,
        halfHeight: VERDICT_RADIUS,
    }));
    const placed: Array<{ arrow: ShogiBoardArrow; label: string; center: Point }> = [];
    const strongestFirst = [...arrows].sort(
        (a, b) => DRAW_ORDER.indexOf(b.emphasis) - DRAW_ORDER.indexOf(a.emphasis),
    );
    for (const arrow of strongestFirst) {
        const to = centerOf(arrow.to, flipBoard);
        if (!to || !arrow.label) continue;
        const from = arrow.from === null ? null : centerOf(arrow.from, flipBoard);
        const size = labelSize(arrow.label, cellPx);
        const halfWidth = size.width / 2;
        const halfHeight = size.height / 2;
        // 矢印が上から来るときだけ下の辺に置く。
        const side = from !== null && from[1] < to[1] ? 1 : -1;
        const lean = from === null || from[0] === to[0] ? 0 : from[0] < to[0] ? 0.18 : -0.18;
        const away = lean > 0 ? 1 : -1;
        const nudges = Array.from({ length: Math.ceil((halfWidth + 1.6) / 0.15) }, (_, step) => {
            const nudge = step * 0.15 * away;
            return step === 0 ? [0] : [nudge, -nudge];
        }).flat();
        const crosses = (box: Box, blocker: ShogiBoardArrow): boolean => {
            const start = blocker.from === null ? null : centerOf(blocker.from, flipBoard);
            const end = centerOf(blocker.to, flipBoard);
            const { width } = STYLE[blocker.emphasis];
            return !!start && !!end && crossesBox(start, end, width * HEAD_HALF, box);
        };
        // 行き先から離れるほど、どの矢印の札か分からなくなる。ほかの矢印には、少しずらしてよけられる
        // ときだけよける。
        const places = [to[1] + side * 0.5, to[1] - side * 0.5]
            .filter((y) => y > 0 && y < 9)
            .flatMap((y, edge) =>
                nudges.map((dx) => {
                    const x = clamp(to[0] + lean + dx, halfWidth + 0.03, 9 - halfWidth - 0.03);
                    const box: Box = { x, y, halfWidth, halfHeight };
                    const others = arrows.some((other) => other !== arrow && crosses(box, other));
                    return { box, cost: Math.abs(dx) + edge * 0.45 + (others ? 0.45 : 0) };
                }),
            )
            .filter(
                ({ box }) =>
                    !crosses(box, arrow) &&
                    boxes.every(
                        (other) =>
                            Math.abs(other.x - box.x) >= other.halfWidth + halfWidth ||
                            Math.abs(other.y - box.y) >= other.halfHeight + halfHeight,
                    ),
            )
            .sort((a, b) => a.cost - b.cost);
        const box = places[0]?.box;
        if (!box) continue;
        const free: Point = [box.x, box.y];
        boxes.push(box);
        placed.push({ arrow, label: arrow.label, center: free });
    }
    return placed;
}

const LABEL_TONE: Record<ShogiBoardArrowEmphasis, Record<"sente" | "gote", string>> = {
    primary: {
        sente: "border-wafuu-shu bg-wafuu-shu text-wafuu-shu-fg",
        gote: "border-wafuu-ai bg-wafuu-ai text-wafuu-ai-fg",
    },
    secondary: {
        sente: "border-wafuu-shu bg-card text-wafuu-shu",
        gote: "border-wafuu-ai bg-card text-wafuu-ai",
    },
    faint: {
        sente: "border-border bg-card text-wafuu-sumi-light",
        gote: "border-border bg-card text-wafuu-sumi-light",
    },
    review: {
        sente: "border-study-best bg-card text-study-best",
        gote: "border-study-best bg-card text-study-best",
    },
};

/** 札の要る矢印を、札と同じ幅の盤でだけ出す。 */
const WITH_LABEL_ONLY = "hidden @min-[21.5rem]:inline";

function VerdictMark({
    mark,
    center,
}: {
    mark: ShogiBoardVerdictMark;
    center: Point;
}): ReactElement {
    const blunder = mark.verdict === "blunder";
    return (
        <g data-verdict={mark.verdict}>
            <circle
                cx={center[0]}
                cy={center[1]}
                r={VERDICT_RADIUS}
                strokeWidth={0.035}
                className={cn("stroke-card", blunder ? "fill-study-blunder" : "fill-study-dubious")}
            />
            <text
                x={center[0]}
                y={center[1]}
                dy="0.36em"
                textAnchor="middle"
                fontSize={blunder ? 0.27 : 0.32}
                fontWeight={700}
                letterSpacing={blunder ? -0.02 : undefined}
                className="fill-card font-sans"
            >
                {blunder ? "??" : "?"}
            </text>
        </g>
    );
}

/**
 * 盤のマス目の上に重ねる矢印と印。クリック・ドラッグは下のマスへ素通しにする。
 * 弱い候補から先に描き、第一候補が上に重なるようにする。
 */
export function ShogiBoardArrows({
    arrows: marks,
    flipBoard,
}: {
    arrows: readonly ShogiBoardMark[];
    flipBoard: boolean;
}): ReactElement | null {
    const [cellPx, setCellPx] = useState(UNMEASURED_CELL_PX);
    const measure = (element: HTMLDivElement | null) => {
        if (!element) return;
        const observer = new ResizeObserver(() => {
            if (element.clientWidth > 0) setCellPx(element.clientWidth / 9);
        });
        observer.observe(element);
        return () => observer.disconnect();
    };
    if (marks.length === 0) return null;
    const arrows = marks.filter((mark): mark is ShogiBoardArrow => "emphasis" in mark);
    const verdicts = marks.flatMap((mark) => {
        const square = "verdict" in mark ? centerOf(mark.square, flipBoard) : null;
        if (!("verdict" in mark) || !square) return [];
        // 駒のマスの右上の角。盤の端では、切れないよう内側へ寄せる。
        const center: Point = [
            clamp(square[0] + 0.4, VERDICT_RADIUS, 9 - VERDICT_RADIUS - 0.02),
            clamp(square[1] - 0.4, VERDICT_RADIUS + 0.02, 9 - VERDICT_RADIUS),
        ];
        return [{ mark, center }];
    });
    const ordered = [...arrows].sort(
        (a, b) => DRAW_ORDER.indexOf(a.emphasis) - DRAW_ORDER.indexOf(b.emphasis),
    );
    const labels = placeLabels(
        arrows,
        flipBoard,
        verdicts.map(({ center }) => center),
        cellPx,
    );
    return (
        <div
            ref={measure}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 [container-type:size]"
        >
            <svg
                aria-hidden="true"
                data-testid="shogi-board-arrows"
                viewBox="0 0 9 9"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
            >
                {ordered.map((arrow) => {
                    const to = centerOf(arrow.to, flipBoard);
                    if (!to) return null;
                    if (arrow.needsLabel && !labels.some((label) => label.arrow === arrow)) {
                        return null;
                    }
                    const { width, opacity } = STYLE[arrow.emphasis];
                    const review = arrow.emphasis === "review";
                    const sente = arrow.side === "sente";
                    const key = `${arrow.from ?? arrow.dropPiece}-${arrow.to}-${arrow.emphasis}`;
                    if (arrow.from === null) {
                        // 駒打ちは駒台の位置が画面の幅で変わるので、矢印にせず行き先に駒の影と輪を描く。
                        const upsideDown = flipBoard
                            ? arrow.side === "sente"
                            : arrow.side === "gote";
                        const image = arrow.dropPiece
                            ? getPieceImagePath(arrow.side, arrow.dropPiece, false, upsideDown)
                            : null;
                        return (
                            <g
                                key={key}
                                data-arrow={arrow.emphasis}
                                data-drop=""
                                className={cn(arrow.needsLabel && WITH_LABEL_ONLY)}
                            >
                                {image && (
                                    <image
                                        href={image}
                                        x={to[0] - 0.45}
                                        y={to[1] - 0.45}
                                        width={0.9}
                                        height={0.9}
                                        opacity={0.32}
                                    />
                                )}
                                <circle
                                    cx={to[0]}
                                    cy={to[1]}
                                    r={0.42}
                                    fill="none"
                                    strokeWidth={width * 0.45}
                                    strokeOpacity={opacity}
                                    className={
                                        review
                                            ? "stroke-study-best"
                                            : sente
                                              ? "stroke-wafuu-shu"
                                              : "stroke-wafuu-ai"
                                    }
                                />
                            </g>
                        );
                    }
                    const from = centerOf(arrow.from, flipBoard);
                    // 移動元と移動先が同じ手は向きが決まらない（描くと座標が NaN になる）。
                    if (!from || (from[0] === to[0] && from[1] === to[1])) return null;
                    return (
                        <path
                            key={key}
                            data-arrow={arrow.emphasis}
                            d={arrowPath(from, to, width)}
                            fillOpacity={opacity}
                            className={cn(
                                review
                                    ? "fill-study-best"
                                    : sente
                                      ? "fill-wafuu-shu"
                                      : "fill-wafuu-ai",
                                arrow.needsLabel && WITH_LABEL_ONLY,
                            )}
                        />
                    );
                })}
                {verdicts.map(({ mark, center }) => (
                    <VerdictMark key={mark.square} mark={mark} center={center} />
                ))}
            </svg>
            {labels.map(({ arrow, label, center }) => (
                <span
                    key={`${arrow.from ?? arrow.dropPiece}-${arrow.to}-${arrow.emphasis}`}
                    data-arrow-label={arrow.emphasis}
                    // マスが 38px に満たない盤では、札が駒の字を覆ってしまうので、矢印だけにする。
                    className={cn(
                        "absolute hidden -translate-x-1/2 -translate-y-1/2 items-center whitespace-nowrap rounded-sm border px-[0.25em] font-semibold leading-none tabular-nums @min-[21.5rem]:flex",
                        LABEL_TONE[arrow.emphasis][arrow.side],
                    )}
                    style={
                        {
                            left: `${(center[0] / 9) * 100}%`,
                            top: `${(center[1] / 9) * 100}%`,
                            height: `max(${(LABEL_HEIGHT / 9) * 100}%, calc(${LABEL_LINE_EM}em + 2px))`,
                            // 札はマスの大きさに合わせて伸び縮みさせる（1 マス = 盤の幅の 1/9）。
                            fontSize: `clamp(${LABEL_FONT.minPx}px, ${(LABEL_FONT.perCell / 9) * 100}cqw, ${LABEL_FONT.maxPx}px)`,
                        } as CSSProperties
                    }
                >
                    {label}
                </span>
            ))}
        </div>
    );
}

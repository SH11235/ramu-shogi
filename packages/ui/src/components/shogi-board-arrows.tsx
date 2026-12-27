import type { PieceType } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { CSSProperties, ReactElement } from "react";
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
    /** 中を塗らずに縁だけを描く。薦める手と、棋譜で指した手のような、種類の違う手を見分ける。 */
    outline?: boolean;
    /** 駒打ちのときの駒。行き先に薄く描く。 */
    dropPiece?: PieceType;
    /**
     * 打つ駒の、駒台の中の位置。盤の左上を 0、1 マスを 1 とする、画面の向きの座標。
     * 盤と駒台の間が決まっている画面で渡すと、輪の代わりに、駒台からの矢印を引く。
     */
    dropFrom?: readonly [number, number];
    /** 矢印の先に付ける短い札。 */
    label?: string;
}

/** 指した手の判定の印。駒のマスの角に付ける。 */
export interface ShogiBoardVerdictMark {
    square: string;
    verdict: "blunder" | "dubious";
}

export type ShogiBoardMark = ShogiBoardArrow | ShogiBoardVerdictMark;

/** 1 手を盤の矢印にする。パス・読めない手・移動元と移動先が同じ手は描けないので null。 */
export function moveArrow(
    usi: string,
    side: ShogiBoardArrow["side"],
    emphasis: ShogiBoardArrowEmphasis,
): ShogiBoardArrow | null {
    const drop = /^([PLNSGBR])\*([1-9][a-i])$/.exec(usi);
    if (drop) return { from: null, to: drop[2], side, emphasis, dropPiece: drop[1] as PieceType };
    const board = /^([1-9][a-i])([1-9][a-i])\+?$/.exec(usi);
    return board && board[1] !== board[2] ? { from: board[1], to: board[2], side, emphasis } : null;
}

const FILES = "987654321";
const RANKS = "abcdefghi";

type Point = readonly [number, number];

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
/** 中を抜いた矢印の、縁の太さ。 */
const OUTLINE_WIDTH = 0.045;

function arrowPath(from: Point, to: Point, width: number): string {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    const ux = dx / length;
    const uy = dy / length;
    const nx = -uy;
    const ny = ux;
    const head = Math.min(width * 2.4, length * 0.6);
    const headHalf = width * 1.25;
    const half = width / 2;
    // 動かす駒の文字を隠しすぎないよう、駒の中心から少し離して描き始める。
    const sx = from[0] + ux * 0.18;
    const sy = from[1] + uy * 0.18;
    const bx = to[0] - ux * head;
    const by = to[1] - uy * head;
    const points: Point[] = [
        [sx + nx * half, sy + ny * half],
        [bx + nx * half, by + ny * half],
        [bx + nx * headHalf, by + ny * headHalf],
        to,
        [bx - nx * headHalf, by - ny * headHalf],
        [bx - nx * half, by - ny * half],
        [sx - nx * half, sy - ny * half],
    ];
    return `M${points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(" L")} Z`;
}

const LABEL_HEIGHT = 0.32;
const VERDICT_RADIUS = 0.21;

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

/** 札のおおよその幅（全角 1 字を 1、半角を 0.6 として数える）。重なりを避けるのに使う。 */
const labelWidth = (label: string): number =>
    [...label].reduce((sum, char) => sum + (char.charCodeAt(0) < 0x100 ? 0.6 : 1), 0) * 0.25 + 0.16;

/**
 * 札の中心を決める。駒の字に重ねないよう、行き先のマスの上下の辺のうち矢印の来ない側にまたがらせ、
 * 先に置いた札・判定の印と重なるときは、同じ辺の左右、反対の辺の順にずらす。
 */
function placeLabels(
    arrows: readonly ShogiBoardArrow[],
    flipBoard: boolean,
    occupied: readonly Point[],
): Array<{ arrow: ShogiBoardArrow; label: string; center: Point }> {
    const boxes = occupied.map(([x, y]) => ({
        x,
        y,
        halfWidth: VERDICT_RADIUS,
        halfHeight: VERDICT_RADIUS,
    }));
    const placed: Array<{ arrow: ShogiBoardArrow; label: string; center: Point }> = [];
    for (const arrow of arrows) {
        const to = centerOf(arrow.to, flipBoard);
        if (!to || !arrow.label) continue;
        const from = arrow.from === null ? null : centerOf(arrow.from, flipBoard);
        const halfWidth = labelWidth(arrow.label) / 2;
        const halfHeight = LABEL_HEIGHT / 2;
        // 矢印が上から来るときだけ下の辺に置く。
        const side = from !== null && from[1] < to[1] ? 1 : -1;
        const lean = from === null || from[0] === to[0] ? 0 : from[0] < to[0] ? 0.18 : -0.18;
        const away = lean > 0 ? 1 : -1;
        const nudges = [0, 0.15, 0.3, 0.45, 0.6, 0.75].map((step) => step * away);
        const candidates = [side * 0.5, side * -0.5].flatMap((dy) =>
            [...nudges, ...nudges.map((nudge) => -nudge)].map(
                (dx): Point => [
                    clamp(to[0] + lean + dx, halfWidth, 9 - halfWidth),
                    clamp(to[1] + dy, halfHeight, 9 - halfHeight),
                ],
            ),
        );
        const free = candidates.find(([x, y]) =>
            boxes.every(
                (box) =>
                    Math.abs(box.x - x) >= box.halfWidth + halfWidth ||
                    Math.abs(box.y - y) >= box.halfHeight + halfHeight,
            ),
        );
        if (!free) continue;
        boxes.push({ x: free[0], y: free[1], halfWidth, halfHeight });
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
        (a, b) =>
            Number(a.outline ?? false) - Number(b.outline ?? false) ||
            DRAW_ORDER.indexOf(a.emphasis) - DRAW_ORDER.indexOf(b.emphasis),
    );
    const labels = placeLabels(
        arrows,
        flipBoard,
        verdicts.map(({ center }) => center),
    );
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 [container-type:size]"
        >
            <svg
                aria-hidden="true"
                data-testid="shogi-board-arrows"
                viewBox="0 0 9 9"
                preserveAspectRatio="none"
                className={cn(
                    "absolute inset-0 h-full w-full",
                    arrows.some(({ dropFrom }) => dropFrom) && "overflow-visible",
                )}
            >
                {ordered.map((arrow) => {
                    const to = centerOf(arrow.to, flipBoard);
                    if (!to) return null;
                    const { width, opacity } = STYLE[arrow.emphasis];
                    const review = arrow.emphasis === "review";
                    const sente = arrow.side === "sente";
                    const { outline = false } = arrow;
                    const key = `${arrow.from ?? arrow.dropPiece}-${arrow.to}-${arrow.emphasis}-${outline}`;
                    const stroke = review
                        ? "stroke-study-best"
                        : sente
                          ? "stroke-wafuu-shu"
                          : "stroke-wafuu-ai";
                    const fill = review
                        ? "fill-study-best"
                        : sente
                          ? "fill-wafuu-shu"
                          : "fill-wafuu-ai";
                    const from =
                        arrow.from === null ? arrow.dropFrom : centerOf(arrow.from, flipBoard);
                    // 移動元と移動先が同じ手は向きが決まらない（描くと座標が NaN になる）。
                    const directed = from && (from[0] !== to[0] || from[1] !== to[1]);
                    const path = directed && (
                        <path
                            key={key}
                            data-arrow={outline ? "outline" : arrow.emphasis}
                            d={arrowPath(from, to, width)}
                            {...(outline
                                ? {
                                      fill: "none",
                                      strokeWidth: OUTLINE_WIDTH,
                                      strokeLinejoin: "round" as const,
                                      className: stroke,
                                  }
                                : { fillOpacity: opacity, className: fill })}
                        />
                    );
                    if (arrow.from !== null) return path || null;
                    const upsideDown = flipBoard ? sente : !sente;
                    const image = arrow.dropPiece
                        ? getPieceImagePath(arrow.side, arrow.dropPiece, false, upsideDown)
                        : null;
                    return (
                        <g key={key} data-arrow={outline ? "outline" : arrow.emphasis} data-drop="">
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
                            {/* 駒台の位置が分からない画面では、行き先に輪を描く。 */}
                            {path || (
                                <circle
                                    cx={to[0]}
                                    cy={to[1]}
                                    r={0.42}
                                    fill="none"
                                    strokeWidth={outline ? OUTLINE_WIDTH : width * 0.45}
                                    strokeOpacity={opacity}
                                    className={stroke}
                                />
                            )}
                        </g>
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
                    // 小さな盤では、札が駒の字を覆ってしまうので出さない。
                    className={cn(
                        "absolute hidden -translate-x-1/2 -translate-y-1/2 items-center whitespace-nowrap rounded-sm border px-[0.25em] font-mono font-semibold leading-none tabular-nums @min-[18rem]:flex",
                        LABEL_TONE[arrow.emphasis][arrow.side],
                    )}
                    style={
                        {
                            left: `${(center[0] / 9) * 100}%`,
                            top: `${(center[1] / 9) * 100}%`,
                            height: `${(LABEL_HEIGHT / 9) * 100}%`,
                            // 札はマスの大きさに合わせて伸び縮みさせる（1 マス = 盤の幅の 1/9）。
                            fontSize: "clamp(9px, 2.7cqw, 15px)",
                        } as CSSProperties
                    }
                >
                    {label}
                </span>
            ))}
        </div>
    );
}

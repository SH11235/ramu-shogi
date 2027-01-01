import type { PieceType } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { CSSProperties, ReactElement } from "react";
import { useState } from "react";
import { getPieceImagePath } from "./shogi-match/utils/constants";

/**
 * AI が薦める手の矢印。候補手は primary（第一候補）・secondary・faint（第一候補から大きく離れた候補）の順に
 * 細く薄くする。review は、指した手の代わりに最善だった手。
 */
export type RecommendedArrowEmphasis = "primary" | "secondary" | "faint" | "review";

/** played は実際に指した手、tried は解き直しで答えた手。どちらも薦める手ではないので、薦める手の色を使わない。 */
export type ShogiBoardArrowEmphasis = RecommendedArrowEmphasis | "played" | "tried";

/** 盤に重ねて示す手（候補手など）。 */
export interface ShogiBoardArrow {
    /** 動かす駒のマス。駒打ちは null。 */
    from: string | null;
    to: string;
    /** 指す側。 */
    side: "sente" | "gote";
    emphasis: ShogiBoardArrowEmphasis;
    /** 駒打ちのときの駒。行き先に薄く描く。 */
    dropPiece?: PieceType;
    /** 矢印の先に付ける言葉の札。小さな盤では出さない。 */
    label?: string;
    /** 候補手の順位。言葉の札を出さない矢印に、丸い番号で付ける。 */
    rank?: number;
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

export const ARROW_STYLE: Record<ShogiBoardArrowEmphasis, { width: number; opacity: number }> = {
    primary: { width: 0.24, opacity: 0.85 },
    secondary: { width: 0.15, opacity: 0.65 },
    faint: { width: 0.09, opacity: 0.55 },
    review: { width: 0.17, opacity: 0.85 },
    played: { width: 0.09, opacity: 0.55 },
    tried: { width: 0.15, opacity: 0.65 },
};

const isRecommended = ({ emphasis }: ShogiBoardArrow): boolean =>
    emphasis !== "played" && emphasis !== "tried";

/** 後に描くものほど上に重なる。 */
const DRAW_ORDER: readonly ShogiBoardArrowEmphasis[] = [
    "played",
    "tried",
    "faint",
    "secondary",
    "primary",
    "review",
];

const GLYPH_GAP = 0.18;
/** 矢じりの幅の半分（軸の太さを 1 とする）。 */
const HEAD_HALF = 1.25;

/** 矢印の輪郭。3〜5 番目の点が矢じり。 */
function arrowOutline(from: Point, to: Point, width: number): Point[] {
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
    return [
        [sx + nx * half, sy + ny * half],
        [bx + nx * half, by + ny * half],
        [bx + nx * headHalf, by + ny * headHalf],
        tip,
        [bx - nx * headHalf, by - ny * headHalf],
        [bx - nx * half, by - ny * half],
        [sx - nx * half, sy - ny * half],
    ];
}

function arrowPath(from: Point, to: Point, width: number): string {
    const points = arrowOutline(from, to, width);
    return `M${points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(" L")} Z`;
}

const LABEL_HEIGHT = 0.32;
const LABEL_LINE_EM = 1.1;
const VERDICT_RADIUS = 0.21;
/** 駒の字の、隠すと読めなくなる範囲の半径。 */
const GLYPH_RADIUS = 0.27;

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

/** 札と番号の文字の大きさ。1 マスの 0.243 倍（盤の幅の 2.7%）だが、読める下限を持つ。 */
const LABEL_FONT = { perCell: 0.243, minPx: 11, maxPx: 15 } as const;
/** 大きさを測るまでの 1 マスの px。文字の下限にも上限にも当たらない大きさ。 */
const UNMEASURED_CELL_PX = 48;
/** 1 マスがこれより小さい盤では、言葉の札が駒の字を覆うので、番号だけにする。 */
const WORDS_MIN_CELL_PX = 344 / 9;
/** 番号の丸の直径（文字の大きさを 1 とする）。 */
const RANK_SIZE_EM = 1.5;

const labelEm = (cellPx: number): number =>
    clamp(cellPx * LABEL_FONT.perCell, LABEL_FONT.minPx, LABEL_FONT.maxPx) / cellPx;

/**
 * 札のおおよその大きさ（1 マスを 1 とする）。重なりと盤の端での切れを避けるのに使う。小さな盤では
 * 文字の下限の分だけ、札がマスに比べて大きくなる。
 */
function labelSize(label: string, cellPx: number): { width: number; height: number } {
    const em = labelEm(cellPx);
    const border = 2 / cellPx;
    // 全角 1 字を 1、半角を 0.6 として数える。
    const ems = [...label].reduce((sum, char) => sum + (/[\u0020-\u00ff]/.test(char) ? 0.6 : 1), 0);
    return {
        width: (ems + 0.5) * em + border,
        height: Math.max(LABEL_HEIGHT, LABEL_LINE_EM * em + border),
    };
}

interface PlacedLabel {
    arrow: ShogiBoardArrow;
    center: Point;
}

interface Box {
    x: number;
    y: number;
    halfWidth: number;
    halfHeight: number;
    /** 丸い印か。丸どうしは、四角で比べるより近くに並べられる。 */
    round?: boolean;
}

const circle = ([x, y]: Point, radius: number): Box => ({
    x,
    y,
    halfWidth: radius,
    halfHeight: radius,
    round: true,
});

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

const inSquare = (square: Point): Box => ({
    x: square[0],
    y: square[1],
    halfWidth: 0.5,
    halfHeight: 0.5,
});

const overlaps = (a: Box, b: Box): boolean =>
    a.round && b.round
        ? Math.hypot(a.x - b.x, a.y - b.y) < a.halfWidth + b.halfWidth
        : Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth &&
          Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight;

/** 成と不成、同じマスへの別の駒打ちのように、盤の上で同じ形になる手か。 */
const sameShape = (a: ShogiBoardArrow, b: ShogiBoardArrow): boolean =>
    a.from === b.from && a.to === b.to;

const strongestFirst = (arrows: readonly ShogiBoardArrow[]): ShogiBoardArrow[] =>
    [...arrows].sort((a, b) => DRAW_ORDER.indexOf(b.emphasis) - DRAW_ORDER.indexOf(a.emphasis));

/** 長い矢印の軸がマスの境の線を横切る所。矢じりと動かす駒の字に掛かる所は除く。 */
function placesOnShaft(
    from: Point,
    to: Point,
    { emphasis }: ShogiBoardArrow,
    size: { width: number; height: number },
): { box: Box; cost: number }[] {
    const { width } = ARROW_STYLE[emphasis];
    const outline = arrowOutline(from, to, width);
    const base: Point = [(outline[2][0] + outline[4][0]) / 2, (outline[2][1] + outline[4][1]) / 2];
    const origin = circle(from, GLYPH_RADIUS);
    return Array.from({ length: 8 }, (_, index) => index + 1).flatMap((y) => {
        if ((y - from[1]) * (y - to[1]) >= 0) return [];
        const x = from[0] + ((to[0] - from[0]) * (y - from[1])) / (to[1] - from[1]);
        const box: Box = { x, y, halfWidth: size.width / 2, halfHeight: size.height / 2 };
        const inside = x - box.halfWidth > 0 && x + box.halfWidth < 9;
        return inside && !crossesBox(base, to, width * HEAD_HALF, box) && !overlaps(box, origin)
            ? [{ box, cost: 0.9 + Math.hypot(x - to[0], y - to[1]) * 0.1 }]
            : [];
    });
}

/**
 * 札の中心を決める。駒の字に重ねないよう、行き先のマスの上下の辺のうち矢印の来ない側の、マスの境の線に
 * またがらせる。盤の枠の側には境の線が無い（中へ寄せると駒の字を隠す）ので、反対の辺で矢印をよけて置く。
 * 先に置いた札・判定の印・矢印と重なるときは、左右にずらす。空きが無い札は出ないので、上に重ねる矢印
 * （最善だった手・第一候補）の札から置く。行き先の近くに空きが無いときは、どの矢印の札か分かるよう、
 * 離れたマスではなく矢印の軸の上に置く。
 */
function placeWords(
    arrows: readonly ShogiBoardArrow[],
    flipBoard: boolean,
    boxes: Box[],
    cellPx: number,
    verdictSquares: readonly string[],
): PlacedLabel[] {
    const placed: PlacedLabel[] = [];
    for (const arrow of strongestFirst(arrows)) {
        const to = centerOf(arrow.to, flipBoard);
        if (!to || !arrow.label) continue;
        // 判定の印の付いた駒に接する札は、その駒の手の札に見える。
        const judged = verdictSquares.flatMap((square) => {
            const center = centerOf(square, flipBoard);
            return center && square !== arrow.to && square !== arrow.from ? [inSquare(center)] : [];
        });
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
            const { width } = ARROW_STYLE[blocker.emphasis];
            return !!start && !!end && crossesBox(start, end, width * HEAD_HALF, box);
        };
        // 行き先から離れるほど、どの矢印の札か分からなくなる。ほかの矢印には、少しずらしてよけられる
        // ときだけよける。
        const costAt = (box: Box): number =>
            (arrows.some((other) => other !== arrow && crosses(box, other)) ? 0.45 : 0) +
            (judged.some((square) => overlaps(box, square)) ? 0.6 : 0);
        const beside = [to[1] + side * 0.5, to[1] - side * 0.5]
            .filter((y) => y > 0 && y < 9)
            .flatMap((y, edge) =>
                nudges.map((dx) => {
                    const x = clamp(to[0] + lean + dx, halfWidth + 0.03, 9 - halfWidth - 0.03);
                    const box: Box = { x, y, halfWidth, halfHeight };
                    return { box, cost: Math.abs(dx) + edge * 0.45 };
                }),
            )
            .filter(({ box }) => !crosses(box, arrow));
        const places = [...beside, ...(from ? placesOnShaft(from, to, arrow, size) : [])]
            .map(({ box, cost }) => ({ box, cost: cost + costAt(box) }))
            .filter(({ box }) => !boxes.some((other) => overlaps(box, other)))
            .sort((a, b) => a.cost - b.cost);
        const box = places[0]?.box;
        if (!box) continue;
        boxes.push(box);
        placed.push({ arrow, center: [box.x, box.y] });
    }
    return placed;
}

/** 点と線分の距離。 */
function distanceToLine(point: Point, from: Point, to: Point): number {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const along = ((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / (dx * dx + dy * dy);
    const ratio = clamp(along, 0, 1);
    return Math.hypot(point[0] - from[0] - dx * ratio, point[1] - from[1] - dy * ratio);
}

/** 閉じた輪郭の辺までの距離。番号の丸は矢印より太いので、中に入ったかは区別しなくてよい。 */
const distanceToOutline = (point: Point, outline: readonly Point[]): number =>
    Math.min(
        ...outline.map((start, index) =>
            distanceToLine(point, start, outline[(index + 1) % outline.length]),
        ),
    );

const distanceToBox = ([x, y]: Point, box: Box): number =>
    box.round
        ? Math.hypot(x - box.x, y - box.y) - box.halfWidth
        : Math.hypot(
              Math.max(0, Math.abs(x - box.x) - box.halfWidth),
              Math.max(0, Math.abs(y - box.y) - box.halfHeight),
          );

const permutations = <T,>(items: readonly T[]): T[][] =>
    items.length === 0
        ? [[]]
        : items.flatMap((item, index) =>
              permutations(items.filter((_, other) => other !== index)).map((rest) => [
                  item,
                  ...rest,
              ]),
          );

const MARK_GAP = 0.02;
const grown = (box: Box, by: number): Box => ({
    ...box,
    halfWidth: box.halfWidth + by,
    halfHeight: box.halfHeight + by,
});

/** 駒打ちの輪の半径。 */
const DROP_RADIUS = 0.42;
/** 番号の置き場所を探す、行き先の中心からのずれ。 */
const RANK_OFFSETS = Array.from({ length: 19 }, (_, index) => (index - 9) * 0.12);

/**
 * 番号の中心を決める。空いた行き先では矢印の先のすぐ前、駒のある行き先では駒の字を隠さないマスの角に置く。
 * そこが矢じり・駒の字・判定の印・ほかの番号に掛かるときは、自分の矢印がいちばん近い所を周りから探す。
 * 順位の分からない矢印を残さないよう、掛かる深さのいちばん小さい所に必ず置く。
 */
function placeRanks(
    arrows: readonly ShogiBoardArrow[],
    flipBoard: boolean,
    boxes: readonly Box[],
    cellPx: number,
    pieceSquares: ReadonlySet<string>,
): PlacedLabel[] {
    const radius = (labelEm(cellPx) * RANK_SIZE_EM) / 2;
    const shapes = arrows.flatMap((arrow) => {
        const to = centerOf(arrow.to, flipBoard);
        if (!to) return [];
        const from = arrow.from === null ? null : centerOf(arrow.from, flipBoard);
        // 同じ形の候補は、上の候補の太さで 1 つだけ描かれる。
        const drawn = strongestFirst(arrows).find((other) => sameShape(other, arrow)) ?? arrow;
        const outline = from
            ? arrowOutline(from, to, ARROW_STYLE[drawn.emphasis].width)
            : Array.from({ length: 16 }, (_, index): Point => {
                  const angle = (index / 8) * Math.PI;
                  return [
                      to[0] + Math.cos(angle) * DROP_RADIUS,
                      to[1] + Math.sin(angle) * DROP_RADIUS,
                  ];
              });
        return [{ arrow, from, to, outline, head: from ? outline.slice(2, 5) : null }];
    });
    // 打つ駒も行き先に薄く描くので、駒のあるマスと同じに扱う。
    const glyphSquares = new Set([
        ...pieceSquares,
        ...arrows.filter(({ from }) => from === null).map(({ to }) => to),
    ]);
    const glyphs = [...glyphSquares].flatMap((square) => {
        const center = centerOf(square, flipBoard);
        return center ? [circle(center, GLYPH_RADIUS)] : [];
    });
    // 印どうしは、縁が触れないだけの隙間を空ける。
    const marks = boxes.map((box) => grown(box, MARK_GAP));
    const spotsOf = (shape: (typeof shapes)[number]): { box: Box; cost: number }[] => {
        const { arrow, from, to, outline, head } = shape;
        const hasGlyph = glyphSquares.has(arrow.to);
        const corner = Math.max(0.38, (GLYPH_RADIUS + 0.01 + radius) / Math.SQRT2);
        const tip = head ? head[1] : to;
        const ahead = from ? (radius + 0.04) / Math.hypot(to[0] - from[0], to[1] - from[1]) : 0;
        const usual: Point[] = hasGlyph
            ? [
                  [to[0] + corner, to[1] - corner],
                  [to[0] - corner, to[1] - corner],
                  [to[0] + corner, to[1] + corner],
                  [to[0] - corner, to[1] + corner],
              ]
            : from
              ? [[tip[0] + (to[0] - from[0]) * ahead, tip[1] + (to[1] - from[1]) * ahead]]
              : [];
        const searched = RANK_OFFSETS.flatMap((dy) =>
            RANK_OFFSETS.map((dx): Point => [to[0] + dx, to[1] + dy]),
        );
        const rivals = shapes.filter((other) => !sameShape(other.arrow, arrow));
        const nearby = glyphs.filter(({ x, y }) => Math.hypot(x - to[0], y - to[1]) < 2.5);
        const within = (value: number) => value >= radius && value <= 9 - radius;
        return [...usual, ...searched].flatMap((center, index) => {
            if (!within(center[0]) || !within(center[1])) return [];
            const depthOf = (distance: number) => Math.max(0, radius - distance);
            const own = distanceToOutline(center, outline);
            const covered = (items: readonly Box[]) =>
                items.reduce((sum, item) => sum + depthOf(distanceToBox(center, item)), 0);
            const crossed = rivals.reduce((sum, rival) => {
                const distance = distanceToOutline(center, rival.outline);
                return (
                    sum +
                    (depthOf(distance) / radius) * 1.2 +
                    (rival.head
                        ? (depthOf(distanceToOutline(center, rival.head)) / radius) * 1.6
                        : 0) +
                    // ほかの矢印のほうが近い番号は、その矢印の順位に見える。
                    Math.max(0, own - distance + 0.05) * 4
                );
            }, 0);
            const outside = Math.max(
                0,
                Math.abs(center[0] - to[0]) - 0.5,
                Math.abs(center[1] - to[1]) - 0.5,
            );
            const cost =
                Math.hypot(center[0] - tip[0], center[1] - tip[1]) +
                own +
                outside +
                crossed +
                covered(nearby) * 6 +
                covered(marks) * 24 +
                (head ? (depthOf(distanceToOutline(center, head)) / radius) * 5 : 0) +
                (index < usual.length ? 0 : 0.15);
            return [{ box: circle(center, radius), cost }];
        });
    };
    const ranked = strongestFirst(arrows).flatMap((arrow) => {
        const shape = shapes.find((candidate) => candidate.arrow === arrow);
        return shape && arrow.rank !== undefined ? [{ arrow, spots: spotsOf(shape) }] : [];
    });
    // 先に置いた番号が後の番号の唯一の空きをふさがないよう、置く順をすべて試す。
    const layouts = permutations(ranked).map((order) => {
        const placed: { arrow: ShogiBoardArrow; box: Box }[] = [];
        let total = 0;
        for (const { arrow, spots } of order) {
            let best: { box: Box; cost: number } | null = null;
            for (const { box, cost } of spots) {
                const hidden = placed.reduce(
                    (sum, other) =>
                        sum +
                        Math.max(0, radius + MARK_GAP - distanceToBox([box.x, box.y], other.box)),
                    0,
                );
                const spot = { box, cost: cost + hidden * 24 };
                if (!best || spot.cost < best.cost) best = spot;
            }
            if (!best) continue;
            placed.push({ arrow, box: best.box });
            total += best.cost;
        }
        return { placed, total };
    });
    const best = layouts.reduce((a, b) => (b.total < a.total ? b : a));
    return ranked.flatMap(({ arrow }): PlacedLabel[] => {
        const box = best.placed.find((spot) => spot.arrow === arrow)?.box;
        return box ? [{ arrow, center: [box.x, box.y] }] : [];
    });
}

/** 薦める手は先後によらず 1 つの色にする。ほかの手は指した側の色にする。 */
const arrowTone = (arrow: ShogiBoardArrow): "best" | "sente" | "gote" =>
    isRecommended(arrow) ? "best" : arrow.side;

const ARROW_FILL = {
    best: "fill-study-best",
    sente: "fill-wafuu-shu",
    gote: "fill-wafuu-ai",
} as const;

const DROP_STROKE = {
    best: "stroke-study-best",
    sente: "stroke-wafuu-shu",
    gote: "stroke-wafuu-ai",
} as const;

const LABEL_TONE = {
    best: "border-study-best text-study-best",
    sente: "border-wafuu-shu text-wafuu-shu",
    gote: "border-wafuu-ai text-wafuu-ai",
} as const;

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
    pieceSquares,
}: {
    arrows: readonly ShogiBoardMark[];
    flipBoard: boolean;
    /** 駒のあるマス。番号を駒の字に重ねないために使う。 */
    pieceSquares: ReadonlySet<string>;
}): ReactElement | null {
    const [cellPx, setCellPx] = useState(UNMEASURED_CELL_PX);
    const measure = (element: HTMLDivElement | null) => {
        if (!element) return;
        const update = () => {
            if (element.clientWidth > 0) setCellPx(element.clientWidth / 9);
        };
        // 大きさで札と番号が入れ替わるので、最初の描画の前に一度測る。
        update();
        const observer = new ResizeObserver(update);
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
    const verdictSquares = verdicts.map(({ mark }) => mark.square);
    const boxes = verdicts.map(({ center }) => circle(center, VERDICT_RADIUS));
    const drawable = arrows.filter((arrow) => {
        const to = centerOf(arrow.to, flipBoard);
        // 移動元と移動先が同じ手は向きが決まらない（描くと座標が NaN になる）。
        return (
            !!to &&
            (arrow.from === null ||
                (arrow.from !== arrow.to && centerOf(arrow.from, flipBoard) !== null))
        );
    });
    const words =
        cellPx >= WORDS_MIN_CELL_PX
            ? placeWords(drawable, flipBoard, boxes, cellPx, verdictSquares)
            : [];
    const worded = new Set(words.map(({ arrow }) => arrow));
    // 実際に指した手は、言葉が無いと「ここに指す」という手がかりに見えるので、矢印も出さない。
    const shown = drawable.filter((arrow) => arrow.emphasis !== "played" || worded.has(arrow));
    // 同じ形の候補を重ねて描くと駒の影も矢印も読めないので、形は上の候補だけを描き、番号は全部に付ける。
    const bodies = strongestFirst(shown).filter(
        (arrow, index, ordered) =>
            arrow.rank === undefined ||
            !ordered
                .slice(0, index)
                .some((above) => above.rank !== undefined && sameShape(above, arrow)),
    );
    const ranks = placeRanks(
        shown.map((arrow) => (worded.has(arrow) ? { ...arrow, rank: undefined } : arrow)),
        flipBoard,
        boxes,
        cellPx,
        pieceSquares,
    );
    const keyOf = (arrow: ShogiBoardArrow) =>
        `${arrow.from ?? arrow.dropPiece}-${arrow.to}-${arrow.emphasis}-${arrow.rank}`;
    const at = ([x, y]: Point): CSSProperties => ({
        left: `${(x / 9) * 100}%`,
        top: `${(y / 9) * 100}%`,
        // 札と番号は、マスの大きさに合わせて伸び縮みさせる（1 マス = 盤の幅の 1/9）。
        fontSize: `clamp(${LABEL_FONT.minPx}px, ${(LABEL_FONT.perCell / 9) * 100}cqw, ${LABEL_FONT.maxPx}px)`,
    });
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
                {bodies.reverse().map((arrow) => {
                    const to = centerOf(arrow.to, flipBoard);
                    if (!to) return null;
                    const { width, opacity } = ARROW_STYLE[arrow.emphasis];
                    const tone = arrowTone(arrow);
                    if (arrow.from === null) {
                        // 駒打ちは駒台の位置が画面の幅で変わるので、矢印にせず行き先に駒の影と輪を描く。
                        const upsideDown = flipBoard
                            ? arrow.side === "sente"
                            : arrow.side === "gote";
                        const image = arrow.dropPiece
                            ? getPieceImagePath(arrow.side, arrow.dropPiece, false, upsideDown)
                            : null;
                        return (
                            <g key={keyOf(arrow)} data-arrow={arrow.emphasis} data-drop="">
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
                                    r={DROP_RADIUS}
                                    fill="none"
                                    strokeWidth={width * 0.45}
                                    strokeOpacity={opacity}
                                    className={DROP_STROKE[tone]}
                                />
                            </g>
                        );
                    }
                    const from = centerOf(arrow.from, flipBoard);
                    if (!from) return null;
                    return (
                        <path
                            key={keyOf(arrow)}
                            data-arrow={arrow.emphasis}
                            d={arrowPath(from, to, width)}
                            fillOpacity={opacity}
                            className={ARROW_FILL[tone]}
                        />
                    );
                })}
                {verdicts.map(({ mark, center }) => (
                    <VerdictMark key={mark.square} mark={mark} center={center} />
                ))}
            </svg>
            {words.map(({ arrow, center }) => (
                <span
                    key={keyOf(arrow)}
                    data-arrow-label={arrow.emphasis}
                    className={cn(
                        "absolute flex -translate-x-1/2 -translate-y-1/2 items-center whitespace-nowrap rounded-sm border px-[0.25em] font-semibold leading-none",
                        arrow.emphasis === "primary"
                            ? "border-study-best bg-study-best text-card"
                            : ["bg-card", LABEL_TONE[arrowTone(arrow)]],
                    )}
                    style={{
                        ...at(center),
                        height: `max(${(LABEL_HEIGHT / 9) * 100}%, calc(${LABEL_LINE_EM}em + 2px))`,
                    }}
                >
                    {arrow.label}
                </span>
            ))}
            {ranks.map(({ arrow, center }) => (
                <span
                    key={keyOf(arrow)}
                    data-arrow-rank={arrow.rank}
                    className={cn(
                        "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border font-bold leading-none tabular-nums",
                        arrow.emphasis === "primary"
                            ? "border-card bg-study-best text-card"
                            : "border-study-best bg-card text-study-best",
                    )}
                    style={{
                        ...at(center),
                        width: `${RANK_SIZE_EM}em`,
                        height: `${RANK_SIZE_EM}em`,
                    }}
                >
                    {arrow.rank}
                </span>
            ))}
        </div>
    );
}

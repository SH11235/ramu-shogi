import { BOARD_FILES, BOARD_RANKS, type BoardState, type Piece } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";

const CELL = 10;
const SIZE = CELL * 9;

const PIECE_CHARS: Record<Piece["type"], string> = {
    K: "玉",
    R: "飛",
    B: "角",
    G: "金",
    S: "銀",
    N: "桂",
    L: "香",
    P: "歩",
};

const PROMOTED_CHARS: Partial<Record<Piece["type"], string>> = {
    R: "龍",
    B: "馬",
    S: "全",
    N: "圭",
    L: "杏",
    P: "と",
};

const GRID_PATH = Array.from({ length: 8 }, (_, index) => {
    const at = (index + 1) * CELL;
    return `M${at} 0V${SIZE}M0 ${at}H${SIZE}`;
}).join("");

/** 升の中心を頂点の基準にした、上向きの駒の形（五角形）。 */
const pentagon = (cx: number, cy: number, up: boolean): string => {
    const s = up ? 1 : -1;
    const points: [number, number][] = [
        [0, -4],
        [3, -2.6],
        [3.6, 4],
        [-3.6, 4],
        [-3, -2.6],
    ];
    return `M${points.map(([x, y]) => `${cx + x} ${cy + y * s}`).join("L")}Z`;
};

interface PlacedPiece {
    piece: Piece;
    cx: number;
    cy: number;
}

function placePieces(board: BoardState): PlacedPiece[] {
    const placed: PlacedPiece[] = [];
    BOARD_RANKS.forEach((rank, row) => {
        BOARD_FILES.forEach((file, column) => {
            const piece = board[`${file}${rank}`];
            if (piece) {
                placed.push({ piece, cx: column * CELL + CELL / 2, cy: row * CELL + CELL / 2 });
            }
        });
    });
    return placed;
}

interface BoardThumbnailProps {
    /** 描く盤。null なら盤の線だけを描く（局面が手元に無いとき）。 */
    board: BoardState | null;
    /** 一辺の大きさ（px）。 */
    size: number;
    /** 駒の描き方。字（駒の名前の 1 字）か、先後で塗り分けた駒の形の印。 */
    pieces?: "glyph" | "mark";
    className?: string;
}

/**
 * 一覧の行に置く局面の縮図。持ち駒と升の座標は描かず、先手を下にした盤面だけを SVG 1 枚で描く。
 * 一覧の何十行でも軽く描けるよう、罫線は path 1 本、駒の形の印は先後・成りごとに path 1 本にまとめる。
 */
export function BoardThumbnail({
    board,
    size,
    pieces = "glyph",
    className,
}: BoardThumbnailProps): ReactElement {
    const placed = board ? placePieces(board) : [];
    return (
        <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            width={size}
            height={size}
            aria-hidden="true"
            className={cn("shrink-0 rounded-sm", className)}
        >
            <rect
                x={0.5}
                y={0.5}
                width={SIZE - 1}
                height={SIZE - 1}
                className="fill-shogi-cell-light stroke-shogi-border"
                strokeWidth={1}
            />
            <path d={GRID_PATH} className="stroke-shogi-border/50" strokeWidth={0.5} fill="none" />
            {pieces === "mark" ? <PieceMarks placed={placed} /> : <PieceGlyphs placed={placed} />}
        </svg>
    );
}

function PieceGlyphs({ placed }: { placed: readonly PlacedPiece[] }): ReactElement {
    return (
        <g fontSize={8.5} fontWeight={700} textAnchor="middle" dominantBaseline="central">
            {placed.map(({ piece, cx, cy }) => (
                <text
                    key={`${cx}-${cy}`}
                    x={cx}
                    y={cy}
                    transform={piece.owner === "gote" ? `rotate(180 ${cx} ${cy})` : undefined}
                    className={piece.promoted ? "fill-wafuu-shu" : "fill-wafuu-sumi"}
                >
                    {(piece.promoted && PROMOTED_CHARS[piece.type]) || PIECE_CHARS[piece.type]}
                </text>
            ))}
        </g>
    );
}

function PieceMarks({ placed }: { placed: readonly PlacedPiece[] }): ReactElement {
    const paths = { sente: "", gote: "", senteP: "", goteP: "" };
    for (const { piece, cx, cy } of placed) {
        const up = piece.owner === "sente";
        const key = `${piece.owner}${piece.promoted ? "P" : ""}` as keyof typeof paths;
        paths[key] += pentagon(cx, cy, up);
    }
    return (
        <g strokeWidth={0.8} strokeLinejoin="round">
            <path d={paths.sente} className="fill-wafuu-sumi stroke-wafuu-sumi" />
            <path d={paths.senteP} className="fill-wafuu-shu stroke-wafuu-shu" />
            <path d={paths.gote} className="fill-wafuu-washi stroke-wafuu-sumi" />
            <path d={paths.goteP} className="fill-wafuu-washi stroke-wafuu-shu" />
        </g>
    );
}

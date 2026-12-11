import { BOARD_FILES, BOARD_RANKS, type BoardState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";

const CELL = 10;
const SIZE = CELL * 9;

const GRID_PATH = Array.from({ length: 8 }, (_, index) => {
    const at = (index + 1) * CELL;
    return `M${at} 0V${SIZE}M0 ${at}H${SIZE}`;
}).join("");

/** 駒の形（五角形）の頂点。升の中心からの位置で、先手の向き（上向き）。 */
const PIECE_SHAPE: readonly (readonly [number, number])[] = [
    [0, -4],
    [3, -2.6],
    [3.6, 4],
    [-3.6, 4],
    [-3, -2.6],
];

const piecePath = (cx: number, cy: number, sente: boolean): string => {
    const direction = sente ? 1 : -1;
    return `M${PIECE_SHAPE.map(([x, y]) => `${cx + x} ${cy + y * direction}`).join("L")}Z`;
};

/** 先後と成りごとに、駒の形を 1 本の path にまとめる。 */
function piecePaths(board: BoardState): Record<"sente" | "gote" | "senteP" | "goteP", string> {
    const paths = { sente: "", gote: "", senteP: "", goteP: "" };
    BOARD_RANKS.forEach((rank, row) => {
        BOARD_FILES.forEach((file, column) => {
            const piece = board[`${file}${rank}`];
            if (!piece) return;
            const sente = piece.owner === "sente";
            const key = `${piece.owner}${piece.promoted ? "P" : ""}` as keyof typeof paths;
            paths[key] += piecePath(column * CELL + CELL / 2, row * CELL + CELL / 2, sente);
        });
    });
    return paths;
}

interface BoardThumbnailProps {
    /** 描く盤。null なら盤の線だけを描く（局面が手元に無いとき）。 */
    board: BoardState | null;
    /** 一辺の大きさ（px）。 */
    size: number;
    className?: string;
}

/**
 * 一覧の行に置く局面の縮図。持ち駒と升の座標は描かず、先手を下にした盤面だけを SVG 1 枚で描く。
 * 一覧の幅では駒の字は読めないので、駒は先手を墨で塗り、後手を白抜きにした形で示す（成駒は朱）。
 * 何十行でも軽く描けるよう、罫線は path 1 本、駒は先後・成りごとに path 1 本にまとめる。
 * 局面が無いときは、駒の無い局面と読まれないよう、盤の色を付けずに罫線だけを薄く描く。
 * 角を丸めると隅の升の駒が欠けるので、角は丸めない。
 */
export function BoardThumbnail({ board, size, className }: BoardThumbnailProps): ReactElement {
    const paths = board ? piecePaths(board) : null;
    return (
        <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            width={size}
            height={size}
            aria-hidden="true"
            className={cn("shrink-0", className)}
        >
            <rect
                x={0.5}
                y={0.5}
                width={SIZE - 1}
                height={SIZE - 1}
                className={
                    paths
                        ? "fill-shogi-cell-light stroke-shogi-border"
                        : "fill-wafuu-washi-warm stroke-border"
                }
                strokeWidth={1}
            />
            <path
                d={GRID_PATH}
                className={paths ? "stroke-shogi-border/50" : "stroke-border"}
                strokeWidth={0.5}
                fill="none"
            />
            {paths && (
                <g strokeLinejoin="round">
                    <path
                        d={paths.sente}
                        className="fill-wafuu-sumi stroke-wafuu-sumi"
                        strokeWidth={0.8}
                    />
                    <path
                        d={paths.senteP}
                        className="fill-wafuu-shu stroke-wafuu-shu"
                        strokeWidth={0.8}
                    />
                    {/* 白抜きは盤の地に沈みやすいので、輪郭を先手より太くする。 */}
                    <path
                        d={paths.gote}
                        className="fill-wafuu-washi stroke-wafuu-sumi"
                        strokeWidth={1.2}
                    />
                    <path
                        d={paths.goteP}
                        className="fill-wafuu-washi stroke-wafuu-shu"
                        strokeWidth={1.2}
                    />
                </g>
            )}
        </svg>
    );
}

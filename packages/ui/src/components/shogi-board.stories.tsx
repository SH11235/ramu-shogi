import { parseStudySfen } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps, CSSProperties } from "react";
import { BoardPatternProvider } from "./board-appearance";
import { ShogiBoard } from "./shogi-board";
import { boardToGrid } from "./shogi-match/utils/positionUtils";

// 駒を選んだときの行き先の印と、選んだマス・直前の手の色。行き先は合法手から求めたものを手で書く。

/** ▲7六歩 △3四歩 の局面 */
const AFTER_TWO_MOVES = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3";
/** ▲7六歩 △3四歩 ▲2二角成 の局面（後手が取り返す番） */
const AFTER_BISHOP_CAPTURE = "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 4";
/** ▲7六歩 △3四歩 ▲2二角成 △同銀 の局面（先手が角を持っている） */
const AFTER_BISHOP_TRADE = "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b B 5";

const gridOf = (sfen: string) => boardToGrid(parseStudySfen(sfen).board);

const emptySquares = (sfen: string) =>
    new Set(
        gridOf(sfen)
            .flat()
            .filter((cell) => cell.piece === null)
            .map((cell) => cell.id),
    );

function BoardFrame({
    pattern = "plain",
    cellSize = 56,
    ...props
}: ComponentProps<typeof ShogiBoard> & { pattern?: "plain" | "checkered"; cellSize?: number }) {
    return (
        <BoardPatternProvider pattern={pattern}>
            <div
                className="flex min-h-screen items-start justify-center bg-background p-2 sm:p-8"
                style={{ "--shogi-cell-size": `${cellSize}px` } as CSSProperties}
            >
                <div className="w-full max-w-[540px]">
                    <ShogiBoard showBoardLabels onSelect={() => {}} {...props} />
                </div>
            </div>
        </BoardPatternProvider>
    );
}

const meta = {
    title: "盤/行き先と直前の手",
    component: BoardFrame,
    args: { grid: gridOf(AFTER_TWO_MOVES) },
} satisfies Meta<typeof BoardFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 相手が指した直後。選んでいる駒は無い */
export const LastMove: Story = {
    args: { lastMove: { from: "3c", to: "3d" } },
};

/** 盤上の角を選んだところ。2二の角は取れる */
export const SelectedPiece: Story = {
    args: {
        lastMove: { from: "3c", to: "3d" },
        selectedSquare: "8h",
        moveShadow: {
            piece: { owner: "sente", type: "B" },
            targets: new Set(["7g", "6f", "5e", "4d", "3c", "2b"]),
        },
    },
};

/** 持ち駒の角を選んだところ。空いているマスすべてに打てる */
export const SelectedHandPiece: Story = {
    args: {
        grid: gridOf(AFTER_BISHOP_TRADE),
        lastMove: { from: "3a", to: "2b" },
        moveShadow: {
            piece: { owner: "sente", type: "B" },
            targets: emptySquares(AFTER_BISHOP_TRADE),
        },
    },
};

/** 市松の盤で角を選んだところ */
export const SelectedPieceCheckered: Story = {
    args: { ...SelectedPiece.args, pattern: "checkered" },
};

/** 表示の設定で行き先の印を切ったとき */
export const TargetsOff: Story = {
    args: { ...SelectedPiece.args, showMoveTargets: false },
};

/** 直前に取られた駒を取り返す。取れるマスが直前の手の移動先と重なる */
export const Recapture: Story = {
    args: {
        grid: gridOf(AFTER_BISHOP_CAPTURE),
        lastMove: { from: "8h", to: "2b" },
        selectedSquare: "3a",
        moveShadow: {
            piece: { owner: "gote", type: "S" },
            targets: new Set(["2b", "3b", "4b"]),
        },
    },
};

/** ヒントの手を出したまま角を選んだところ */
export const SelectedPieceWithHint: Story = {
    args: { ...SelectedPiece.args, hintMove: { from: "8h", to: "2b", side: "sente" } },
};

/** マスの幅が px の端数になる盤。行の間にすき間が出ても、罫線と同じ色に見える */
export const FractionalCells: Story = {
    args: { cellSize: 48.6 },
};

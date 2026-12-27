import type { BoardState } from "@shogi/app-core";

/** 判子の大きさの半分 (マス) と、中央からずらせる幅 */
const HALF = { x: 2.2, y: 1.9 };
const SHIFTS = { x: [0, -2.2, 2.2, -1.1, 1.1], y: [0, 2.4, 1.2, -1.2, -2.4] };

/** 詰み上がりの駒になるべく重ならない判子の位置。同じ重なりなら中央に近い方 */
export function stampOffset(board: BoardState): { x: number; y: number } {
    const pieces = Object.entries(board)
        .filter(([, piece]) => piece)
        .map(([square]) => ({
            x: 5 - Number(square[0]),
            y: "abcdefghi".indexOf(square[1]) - 4,
        }));
    const candidates = SHIFTS.y.flatMap((y) => SHIFTS.x.map((x) => ({ x, y })));
    const cost = ({ x, y }: { x: number; y: number }) =>
        pieces.filter((p) => Math.abs(p.x - x) < HALF.x + 0.4 && Math.abs(p.y - y) < HALF.y + 0.4)
            .length *
            100 +
        Math.abs(x) +
        Math.abs(y);
    return candidates.reduce((best, next) => (cost(next) < cost(best) ? next : best));
}

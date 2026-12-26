import type { BoardCorners } from "@shogi/board-reader";
import { expect, it } from "vitest";
import { cellCrop, moveCorner } from "./corners";

const quad: BoardCorners = [
    [10, 20],
    [910, 20],
    [910, 470],
    [10, 470],
];
it("clamps to original pixels without crossing edges", () => {
    expect(moveCorner(quad, 0, 10, 20, 960, 480)).toBe(quad);
    const edge = moveCorner(quad, 0, -1, 20, 960, 480);
    expect(moveCorner(edge, 0, -1, 20, 960, 480)).toBe(edge);
    expect(moveCorner(quad, 0, -2, -5, 960, 480)[0]).toEqual([0, 0]);
    expect(moveCorner(quad, 2, 990, 500, 960, 480)[2]).toEqual([960, 480]);
    expect(moveCorner(quad, 0, 900, 460, 960, 480)).toBe(quad);
    expect(moveCorner(quad, 0, 910, 20, 960, 480)).toBe(quad);
});
it("maps all squares to their source, including a trapezoid", () => {
    for (let i = 0; i < 81; i++) {
        const crop = cellCrop(quad, i);
        expect(crop.x).toBeCloseTo(10 + 100 * (i % 9));
        expect(crop.y).toBeCloseTo(20 + 50 * Math.floor(i / 9));
        expect(crop.width).toBeCloseTo(100);
        expect(crop.height).toBeCloseTo(50);
    }
    const angled: BoardCorners = [
        [100, 0],
        [800, 0],
        [900, 900],
        [0, 900],
    ];
    expect(cellCrop(angled, 0).width).toBeLessThan(cellCrop(angled, 72).width);
});

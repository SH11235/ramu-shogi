import type { BoardCorners } from "@shogi/board-reader";

export function moveCorner(
    corners: BoardCorners,
    index: number,
    x: number,
    y: number,
    width: number,
    height: number,
): BoardCorners {
    const next: [...BoardCorners] = [...corners];
    next[index] = [Math.max(0, Math.min(x, width)), Math.max(0, Math.min(y, height))];
    if (next[index][0] === corners[index][0] && next[index][1] === corners[index][1])
        return corners;
    // 交差した四辺や面積のない四角形は射影変換できない。
    for (let i = 0; i < 4; i++) {
        const [ax, ay] = next[i],
            [bx, by] = next[(i + 1) % 4],
            [cx, cy] = next[(i + 2) % 4];
        if ((bx - ax) * (cy - ay) <= (by - ay) * (cx - ax)) return corners;
    }
    return next;
}

export function cellCrop(corners: BoardCorners, index: number) {
    const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = corners;
    const det = (bx - cx) * (dy - cy) - (dx - cx) * (by - cy);
    const g = ((ax - bx + cx - dx) * (dy - cy) - (ay - by + cy - dy) * (dx - cx)) / det;
    const h = ((ay - by + cy - dy) * (bx - cx) - (ax - bx + cx - dx) * (by - cy)) / det;
    function project(col: number, row: number) {
        const u = col / 9,
            v = row / 9;
        const axis = (a: number, b: number, d: number) =>
            (a * (1 - u - v) + b * (1 + g) * u + d * (1 + h) * v) / (1 + g * u + h * v);
        return [axis(ax, bx, dx), axis(ay, by, dy)];
    }
    const col = index % 9,
        row = Math.floor(index / 9);
    const points = [
        project(col, row),
        project(col + 1, row),
        project(col + 1, row + 1),
        project(col, row + 1),
    ];
    const xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]);
    const x = Math.min(...xs),
        y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

import type { Box } from "./grid";
import type { BoardCorners, Pixels } from "./types";

const CELL = 32;

export function boxToQuad(b: Box): BoardCorners {
    return [
        [b.x0, b.y0],
        [b.x1, b.y0],
        [b.x1, b.y1],
        [b.x0, b.y1],
    ];
}

// 単位正方形 -> 四角形 (左上, 右上, 右下, 左下) の射影変換
function homography(q: BoardCorners) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2,
        dx2 = x3 - x2,
        dx3 = x0 - x1 + x2 - x3,
        dy1 = y1 - y2,
        dy2 = y3 - y2,
        dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1,
        g = (dx3 * dy2 - dx2 * dy3) / den,
        h = (dx1 * dy3 - dx3 * dy1) / den;
    return [
        x1 - x0 + g * x1,
        x3 - x0 + h * x3,
        x0,
        y1 - y0 + g * y1,
        y3 - y0 + h * y3,
        y0,
        g,
        h,
        1,
    ];
}

export function cutCells(img: Pixels, quad: BoardCorners, cell = CELL) {
    const { width: w, height: h, data: d } = img,
        H = homography(quad),
        N = 9 * cell;
    const out = new Float32Array(81 * 3 * cell * cell),
        area = cell * cell;
    const at = (u: number, v: number) => {
        const z = H[6] * u + H[7] * v + 1;
        return [(H[0] * u + H[1] * v + H[2]) / z, (H[3] * u + H[4] * v + H[5]) / z];
    };
    for (let Y = 0; Y < N; Y++)
        for (let X = 0; X < N; X++) {
            const [ax, ay] = at(X / N, Y / N),
                [bx, by] = at((X + 1) / N, (Y + 1) / N);
            const n = Math.min(
                8,
                Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)))),
            );
            let r = 0,
                g = 0,
                b = 0;
            for (let j = 0; j < n; j++)
                for (let i = 0; i < n; i++) {
                    const [sx0, sy0] = at((X + (i + 0.5) / n) / N, (Y + (j + 0.5) / n) / N);
                    const sx = Math.min(w - 1.001, Math.max(0, sx0 - 0.5)),
                        sy = Math.min(h - 1.001, Math.max(0, sy0 - 0.5));
                    const x = sx | 0,
                        y = sy | 0,
                        fx = sx - x,
                        fy = sy - y,
                        p = (y * w + x) * 4,
                        q = p + w * 4;
                    const a = (1 - fx) * (1 - fy),
                        c = fx * (1 - fy),
                        e = (1 - fx) * fy,
                        f = fx * fy;
                    r += d[p] * a + d[p + 4] * c + d[q] * e + d[q + 4] * f;
                    g += d[p + 1] * a + d[p + 5] * c + d[q + 1] * e + d[q + 5] * f;
                    b += d[p + 2] * a + d[p + 6] * c + d[q + 2] * e + d[q + 6] * f;
                }
            const m = ((Y / cell) | 0) * 9 + ((X / cell) | 0),
                o = m * 3 * area + (Y % cell) * cell + (X % cell),
                k = 1 / (255 * n * n);
            out[o] = r * k;
            out[o + area] = g * k;
            out[o + 2 * area] = b * k;
        }
    return out;
}

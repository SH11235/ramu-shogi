import type { BoardCorners, Pixels } from "./types";
import { boxToQuad } from "./warp";

// 等間隔の罫線の中心を元画像で再推定する。途切れた線や片側だけの境界は除外する。
function alignAxis(
    img: Pixels,
    vertical: boolean,
    start: number,
    end: number,
    low: number,
    high: number,
) {
    const step = (end - start) / 9,
        radius = Math.min(6, step * 0.24);
    const gap = Math.max(2, Math.round(Math.min(step * 0.15, 5)));
    const at = (p: number, t: number) => {
        const j = 4 * (vertical ? t * img.width + p : p * img.width + t);
        return (img.data[j] + 2 * img.data[j + 1] + img.data[j + 2]) / 4;
    };
    const lines = [];
    for (let k = 0; k <= 9; k++) {
        const center = start + k * step;
        let best = 0,
            pos = 0;
        for (let p = Math.ceil(center - radius - 0.5); p <= center + radius - 0.5; p++) {
            if (p - gap < 0 || p + gap >= (vertical ? img.width : img.height)) continue;
            let weight = 0;
            for (let t = Math.ceil(low); t < high; t++) {
                const m = at(p, t),
                    l = at(p - gap, t) - m,
                    r = at(p + gap, t) - m;
                weight += Math.min(100, Math.max(0, Math.min(l, r)));
            }
            if (weight > best) {
                best = weight;
                pos = p + 0.5;
            }
        }
        if (best > 20 * (high - low)) lines.push({ k, pos });
    }
    if (lines.length < 7) return [start, end];
    const n = lines.length,
        x = lines.reduce((s, v) => s + v.k, 0) / n,
        y = lines.reduce((s, v) => s + v.pos, 0) / n;
    const pitch =
        lines.reduce((s, v) => s + (v.k - x) * (v.pos - y), 0) /
        lines.reduce((s, v) => s + (v.k - x) ** 2, 0);
    const a = y - pitch * x;
    if (lines.some((v) => Math.abs(a + pitch * v.k - v.pos) > 1.1)) return [start, end];
    return [a, a + 9 * pitch];
}
export function alignGrid(img: Pixels, quad: BoardCorners) {
    const [[l, t], , [r, b]] = quad;
    const [x0, x1] = alignAxis(img, true, l, r, t, b);
    const [y0, y1] = alignAxis(img, false, t, b, l, r);
    const dx = (Math.max(Math.abs(x0 - l), Math.abs(x1 - r)) * 9) / (r - l);
    const dy = (Math.max(Math.abs(y0 - t), Math.abs(y1 - b)) * 9) / (b - t);
    if (Math.max(dx, dy) < 0.1 || x0 < 0 || y0 < 0 || x1 > img.width || y1 > img.height) return;
    return boxToQuad({ x0, x1, y0, y1 });
}

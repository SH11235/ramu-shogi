import type { Pixels } from "./types";

interface Gray {
    w: number;
    h: number;
    g: Float32Array;
}
type LineMaps = ReturnType<typeof lineMaps>;
interface Segment {
    x: number;
    a: number;
    b: number;
    len: number;
}
interface Axis {
    x0: number;
    p: number;
}
export interface Box {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
}
type Grid = Box & { score: number; lineX: number[]; lineY: number[]; rank: number };
function toGray(img: Pixels) {
    const { width: w, height: h, data: d } = img;
    const g = new Float32Array(w * h);
    for (let i = 0, p = 0; i < g.length; i++, p += 4)
        g[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    return { w, h, g };
}

function shrink(src: Gray, w2: number, h2: number) {
    const { w, h, g } = src;
    if (w2 === w && h2 === h) return src;
    const tmp = new Float32Array(w2 * h),
        out = new Float32Array(w2 * h2);
    const sx = w / w2,
        sy = h / h2;
    for (let x = 0; x < w2; x++) {
        const a = x * sx,
            b = Math.min(w, a + sx),
            i0 = Math.floor(a),
            i1 = Math.ceil(b);
        for (let y = 0; y < h; y++) {
            let s = 0;
            for (let i = i0; i < i1; i++) s += g[y * w + i] * (Math.min(b, i + 1) - Math.max(a, i));
            tmp[y * w2 + x] = s / (b - a);
        }
    }
    for (let y = 0; y < h2; y++) {
        const a = y * sy,
            b = Math.min(h, a + sy),
            i0 = Math.floor(a),
            i1 = Math.ceil(b);
        for (let i = i0; i < i1; i++) {
            const f = (Math.min(b, i + 1) - Math.max(a, i)) / (b - a);
            for (let x = 0; x < w2; x++) out[y * w2 + x] += tmp[i * w2 + x] * f;
        }
    }
    return { w: w2, h: h2, g: out };
}

function transpose({ w, h, g }: Gray) {
    const t = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[x * h + y] = g[y * w + x];
    return { w: h, h: w, g: t };
}

// 縦線の応答。dark/light は線の明暗ごとの尾根、edge は外枠用の段差。列ごとの累積和で返す。
function lineMaps({ w, h, g }: Gray, thr: number) {
    const dark = new Uint8Array(w * h),
        light = new Uint8Array(w * h),
        edge = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        const r = y * w;
        for (let x = 1; x < w - 1; x++) {
            const c = g[r + x];
            // Only the threshold crossings matter, not the maximum contrast.
            let dk = 0,
                lt = 0;
            const radius = Math.min(3, x, w - 1 - x);
            for (let d = 1; d <= radius; d++) {
                const a = c - g[r + x - d],
                    b = c - g[r + x + d];
                dk |= Number(a < -thr) & Number(b < -thr);
                lt |= Number(a > thr) & Number(b > thr);
            }
            dark[r + x] = dk;
            light[r + x] = lt;
            edge[r + x] = dk | lt | Number(Math.abs(g[r + x + 1] - g[r + x - 1]) > thr * 1.5);
        }
    }
    const cum = (m: Uint8Array) => {
        const c = new Int32Array(w * (h + 1));
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) c[(y + 1) * w + x] = c[y * w + x] + m[y * w + x];
        return c;
    };
    return { w, h, dark, light, cDark: cum(dark), cLight: cum(light), cEdge: cum(edge) };
}

function segments(m: LineMaps, minLen: number) {
    const { w, h } = m,
        segs: Segment[] = [];
    for (const map of [m.dark, m.light]) {
        for (let x = 1; x < w - 1; x++) {
            let start = -1,
                last = -1,
                hit = 0;
            const flush = () => {
                if (start >= 0) {
                    const len = last - start + 1;
                    if (len >= minLen && hit / len > 0.7)
                        segs.push({ x, a: start, b: last + 1, len });
                }
                start = -1;
                hit = 0;
            };
            for (let y = 0; y < h; y++) {
                const i = y * w + x;
                if (map[i] || map[i - 1] || map[i + 1]) {
                    if (start < 0) start = y;
                    last = y;
                    hit++;
                } else if (start >= 0 && y - last > 5) flush();
            }
            flush();
        }
    }
    segs.sort((p, q) => q.len - p.len);
    const keep: Segment[] = [];
    for (const s of segs) {
        if (keep.length >= 160) break;
        if (
            !keep.some(
                (k) =>
                    Math.abs(k.x - s.x) <= 2 &&
                    Math.min(k.b, s.b) - Math.max(k.a, s.a) > 0.5 * s.len,
            )
        )
            keep.push(s);
    }
    return keep;
}

// 等間隔に並ぶ線の仮説 (先頭の位置 x0, 間隔 p)
function hypotheses(segs: Segment[], w: number, minCell: number) {
    const hyp = new Map<string, Axis>();
    for (let i = 0; i < segs.length; i++)
        for (let j = 0; j < segs.length; j++) {
            const s = segs[i],
                t = segs[j],
                dx = t.x - s.x;
            if (dx < minCell) continue;
            const ov = Math.min(s.b, t.b) - Math.max(s.a, t.a);
            if (ov < 0.6 * Math.min(s.len, t.len)) continue;
            for (let n = 1; n <= 9; n++) {
                const p = dx / n;
                if (p < minCell) break;
                if (n > 2 && n < 9 && n !== 8) continue;
                for (let k = 0; k + n <= 9; k++) {
                    const x0 = s.x - k * p;
                    if (x0 < -2 || x0 + 9 * p > w + 1) continue;
                    const key = `${Math.round(x0 / 2)}_${Math.round(p * 4)}`;
                    if (!hyp.has(key)) hyp.set(key, { x0, p });
                }
            }
        }
    // Each grid hypothesis queries ten small intervals of integer columns.
    const longest = new Int32Array(w);
    for (const s of segs) longest[s.x] = Math.max(longest[s.x], s.len);
    const out = [];
    for (const h of hyp.values()) {
        let sup = 0,
            cnt = 0;
        const tol = Math.max(1.6, h.p * 0.045);
        for (let k = 0; k <= 9; k++) {
            let best = 0;
            const x = h.x0 + k * h.p;
            const end = Math.min(w - 1, Math.ceil(x + tol));
            for (let j = Math.max(0, Math.floor(x - tol)); j <= end; j++)
                if (longest[j] > best && Math.abs(j - x) <= tol) best = longest[j];
            if (best) {
                cnt++;
                sup += Math.min(best, 10 * h.p);
            }
        }
        if (cnt >= 5) out.push({ ...h, cnt, sup: (sup / (10 * h.p)) * Math.sqrt(h.p) });
    }
    out.sort((a, b) => b.sup - a.sup);
    const keep: Axis[] = [];
    for (const h of out) {
        if (keep.length >= 70) break;
        if (
            !keep.some(
                (k) =>
                    Math.abs(k.x0 - h.x0) < 2.5 && Math.abs(k.x0 + 9 * k.p - h.x0 - 9 * h.p) < 2.5,
            )
        )
            keep.push(h);
    }
    return keep;
}

function coverage(cum: Int32Array, m: LineMaps, x: number, y0: number, y1: number) {
    const a = Math.max(0, Math.round(y0)),
        b = Math.min(m.h, Math.round(y1)),
        xi = Math.round(x);
    if (b <= a) return 0;
    let best = 0;
    for (let dx = -1; dx <= 1; dx++) {
        const c = xi + dx;
        if (c < 0 || c >= m.w) continue;
        best = Math.max(best, cum[b * m.w + c] - cum[a * m.w + c]);
    }
    return best / (b - a);
}

function axisScore(m: LineMaps, x0: number, p: number, y0: number, y1: number) {
    let half = 0;
    let sd = 0,
        sl = 0;
    const cd = [],
        cl = [];
    for (let k = 1; k <= 8; k++) {
        const d = coverage(m.cDark, m, x0 + k * p, y0, y1),
            l = coverage(m.cLight, m, x0 + k * p, y0, y1);
        cd.push(d);
        cl.push(l);
        sd += d;
        sl += l;
    }
    const useDark = sd >= sl;
    const inner = useDark ? cd : cl;
    for (let k = 0; k < 9; k++)
        half += coverage(useDark ? m.cDark : m.cLight, m, x0 + (k + 0.5) * p, y0, y1);
    const o0 = coverage(m.cEdge, m, x0, y0, y1),
        o1 = coverage(m.cEdge, m, x0 + 9 * p, y0, y1);
    // Only eight entries. Sort in place to avoid copies in the refinement loop.
    for (let i = 1; i < 8; i++) {
        let j = i;
        const value = inner[i];
        while (j > 0 && value < inner[j - 1]) {
            inner[j] = inner[j - 1];
            j--;
        }
        inner[j] = value;
    }
    // 矢印や駒で隠れた 2 本までは無視する
    let total = 0;
    for (let i = 2; i < 8; i++) total += inner[i];
    const mean = total / 6;
    return {
        score: mean * 0.7 + 0.15 * (Math.min(1, o0) + Math.min(1, o1)) - 0.45 * (half / 9),
        mean,
        worst: inner[2],
        o0,
        o1,
    };
}

function boxScore(mv: LineMaps, mh: LineMaps, b: Box) {
    const px = (b.x1 - b.x0) / 9,
        py = (b.y1 - b.y0) / 9;
    const v = axisScore(mv, b.x0, px, b.y0, b.y1),
        h = axisScore(mh, b.y0, py, b.x0, b.x1);
    return {
        s: (v.score + h.score) / 2 - Math.max(0, 0.45 - Math.min(v.worst, h.worst)) * 0.5,
        v,
        h,
    };
}

function refine(mv: LineMaps, mh: LineMaps, b: Box) {
    let cur = { ...b },
        best = boxScore(mv, mh, cur).s;
    for (const step of [2, 1, 0.5]) {
        for (let it = 0; it < 12; it++) {
            let moved = false;
            for (const key of [["x0"], ["x1"], ["y0"], ["y1"], ["x0", "x1"], ["y0", "y1"]] as const)
                for (const d of [-step, step]) {
                    const n = { ...cur };
                    for (const k of key) n[k] += d;
                    const s = boxScore(mv, mh, n).s;
                    if (s > best + 1e-4) {
                        best = s;
                        cur = n;
                        moved = true;
                    }
                }
            if (!moved) break;
        }
    }
    // 10 本ずつの線が実際にどれだけ見えているか。端が切れた・隠れた盤の判定に使う
    const lines = (m: LineMaps, a: number, b: number, c: number, d: number) =>
        Array.from({ length: 10 }, (_, k) => coverage(m.cEdge, m, a + (k * (b - a)) / 9, c, d));
    return {
        ...cur,
        score: best,
        lineX: lines(mv, cur.x0, cur.x1, cur.y0, cur.y1),
        lineY: lines(mh, cur.y0, cur.y1, cur.x0, cur.x1),
    };
}

export function detectGrid(img: Pixels): Grid | undefined {
    const full = toGray(img),
        results: Grid[] = [];
    const L = Math.max(full.w, full.h);
    const sizes = [1100, 1800];
    const tried = new Set();
    for (const size of sizes) {
        const s = Math.min(1, size / L);
        if (tried.has(s)) continue;
        tried.add(s);
        const g = shrink(
            full,
            Math.max(1, Math.round(full.w * s)),
            Math.max(1, Math.round(full.h * s)),
        );
        for (const thr of [9, 5]) {
            const mv = lineMaps(g, thr),
                mh = lineMaps(transpose(g), thr);
            const minCell = 9,
                minLen = Math.max(24, Math.min(g.w, g.h) * 0.05);
            const hx = hypotheses(segments(mv, minLen), g.w, minCell),
                hy = hypotheses(segments(mh, minLen), g.h, minCell);
            const cand = [];
            for (const a of hx)
                for (const b of hy) {
                    const r = b.p / a.p;
                    if (r < 0.85 || r > 1.3) continue;
                    const box = { x0: a.x0, x1: a.x0 + 9 * a.p, y0: b.x0, y1: b.x0 + 9 * b.p };
                    const sc = boxScore(mv, mh, box).s;
                    if (sc > 0.3) cand.push({ ...box, score: sc, rank: sc * (a.p * b.p) ** 0.12 });
                }
            cand.sort((p, q) => q.rank - p.rank);
            const kept: Grid[] = [];
            for (const c of cand.slice(0, 60)) {
                if (kept.length >= 6) break;
                const f = { ...refine(mv, mh, c), rank: 0 };
                f.rank = f.score * (((f.x1 - f.x0) * (f.y1 - f.y0)) / 81) ** 0.12;
                const iou = (k: Box) => {
                    const iw = Math.min(k.x1, f.x1) - Math.max(k.x0, f.x0),
                        ih = Math.min(k.y1, f.y1) - Math.max(k.y0, f.y0);
                    return iw > 0 && ih > 0
                        ? (iw * ih) /
                              Math.min((k.x1 - k.x0) * (k.y1 - k.y0), (f.x1 - f.x0) * (f.y1 - f.y0))
                        : 0;
                };
                const dup = kept.findIndex((k) => iou(k) > 0.4);
                if (dup < 0) kept.push(f);
                else if (f.rank > kept[dup].rank) kept[dup] = f;
            }
            for (const k of kept) {
                const x0 = k.x0 / s,
                    x1 = k.x1 / s,
                    y0 = k.y0 / s,
                    y1 = k.y1 / s;
                // 縮尺の違う候補を比較できるよう、元の画素数で重み付けする。
                const rank =
                    k.score * (((x1 - x0) * (y1 - y0)) / 81) ** 0.12 * (thr === 5 ? 0.93 : 1);
                results.push({ ...k, x0, x1, y0, y1, rank });
            }
            if (results.some((r) => r.score > 0.8)) break;
        }
        if (results.some((r) => r.score > 0.7)) break;
    }
    return results.sort((a, b) => b.rank - a.rank)[0];
}

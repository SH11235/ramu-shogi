import { basePiece, issues } from "./board";
import { infer, type Model } from "./cnn";
import { detectGrid } from "./grid";
import type { BoardCorners, BoardReadResult, Pixels, SquareReading } from "./types";
import { boxToQuad, cutCells } from "./warp";

const KIND = ["P", "L", "N", "S", "G", "B", "R", "K", "+P", "+L", "+N", "+S", "+B", "+R"];
const CLS = [...KIND, ...KIND.map((k) => k.toLowerCase()), ""];
const GRID_MIN = 0.7,
    EDGE_MIN = 0.65,
    LOW = 0.75,
    REREAD = 0.9,
    TOO_MANY = 16;

export function decode(prob: Float32Array): SquareReading[] {
    const order: [number, number][][] = [],
        pos = new Uint8Array(81);
    for (let i = 0; i < 81; i++)
        order.push(
            [...prob.subarray(i * 29, i * 29 + 29)]
                .map((p, k): [number, number] => [p, k])
                .sort((a, b) => b[0] - a[0]),
        );
    const board = order.map((o) => CLS[o[0][1]]),
        fixed = new Set<number>();
    for (let step = 0; step < 60; step++) {
        // 最初の違反を直すと、後続の違反の組み合わせも変わる。
        const violation = issues(board).next().value;
        if (!violation || violation.kind === "missingKing") break;
        const v = violation.squares;
        let best: { i: number; q: number; cost: number } | null = null;
        for (const i of v) {
            const kind = basePiece(board[i]);
            for (let q = pos[i] + 1; q < 29; q++) {
                const c = CLS[order[i][q][1]];
                if (v.length > 2 && basePiece(c) === kind) continue;
                const cost = Math.log(order[i][pos[i]][0] + 1e-9) - Math.log(order[i][q][0] + 1e-9);
                if (!best || cost < best.cost) best = { i, q, cost };
                break;
            }
        }
        if (!best) break;
        pos[best.i] = best.q;
        board[best.i] = CLS[order[best.i][best.q][1]];
        fixed.add(best.i);
    }

    return board.map((piece, i) => ({
        piece,
        doubtful: fixed.has(i) || order[i][0][0] < LOW,
        choices: order[i].slice(0, 3).map(([, k]) => CLS[k]),
    }));
}
// 自信の低いマスだけ 180 度回して読み直し、先後を入れ替えた確率と平均する
function refine(model: Model, cells: Float32Array, prob: Float32Array) {
    const sz = 3 * 1024,
        idx = [];
    for (let i = 0; i < 81; i++) {
        let m = 0;
        for (let k = 0; k < 29; k++) m = Math.max(m, prob[i * 29 + k]);
        if (m < REREAD) idx.push(i);
    }
    if (!idx.length) return prob;
    const c = new Float32Array(idx.length * sz);
    idx.forEach((i, n) => {
        for (let ch = 0; ch < 3; ch++)
            for (let p = 0; p < 1024; p++)
                c[n * sz + ch * 1024 + p] = cells[i * sz + ch * 1024 + 1023 - p];
    });
    const q = infer(model, c, idx.length);
    idx.forEach((i, n) => {
        for (let k = 0; k < 29; k++) {
            const o = k === 28 ? 28 : (k + 14) % 28;
            prob[i * 29 + k] = (prob[i * 29 + k] + q[n * 29 + o]) / 2;
        }
    });
    return prob;
}

function locate(img: Pixels) {
    const box = detectGrid(img);
    if (!box || box.score < GRID_MIN) return;
    // 反対側にもう1升入らないときだけ、見えない線の数だけ枠をずらす。
    const w = (box.x1 - box.x0) / 9,
        h = (box.y1 - box.y0) / 9,
        missing = (v: number[]) => {
            let n = 0;
            while (n < 4 && v[n] < EDGE_MIN) n++;
            return n;
        };
    const l = missing(box.lineX),
        r = missing([...box.lineX].reverse()),
        t = missing(box.lineY),
        b = missing([...box.lineY].reverse());
    const edge = !(l || r || t || b);
    let dx = 0,
        dy = 0;
    if (l && box.x1 + w > img.width) dx = l * w;
    else if (r && box.x0 - w < 0) dx = -r * w;
    if (t && box.y1 + h > img.height) dy = t * h;
    else if (b && box.y0 - h < 0) dy = -b * h;

    return {
        corners: boxToQuad({ x0: box.x0 + dx, x1: box.x1 + dx, y0: box.y0 + dy, y1: box.y1 + dy }),
        edge,
    };
}

function validFrame(points: BoardCorners) {
    return points.every(([x, y], i) => {
        const [x1, y1] = points[(i + 1) % 4];
        const [x2, y2] = points[(i + 2) % 4];
        const cross = (x1 - x) * (y2 - y) - (y1 - y) * (x2 - x);
        return Number.isFinite(cross) && cross > 0;
    });
}

export function recognize(img: Pixels, model: Model, corners?: BoardCorners): BoardReadResult {
    if (corners && !validFrame(corners)) return { ok: false, reason: "noBoard" };
    const frame = corners ? { corners, edge: true } : locate(img);
    if (!frame || img.width < 2 || img.height < 2) return { ok: false, reason: "noBoard" };
    const cells = cutCells(img, frame.corners);
    const squares = decode(refine(model, cells, infer(model, cells)));
    return {
        ok: true,
        reading: {
            corners: frame.corners,
            squares,
            needsCheck: !frame.edge || squares.filter((s) => s.doubtful).length > TOO_MANY,
        },
    };
}

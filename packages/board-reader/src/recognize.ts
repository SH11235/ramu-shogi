import { alignGrid } from "./align";
import { basePiece, issues, missingPieces } from "./board";
import { infer, type Model } from "./cnn";
import { rereadWood, reviewGold, reviewSteps } from "./gold";
import { detectGrid } from "./grid";
import { hasEffect, hasNotice } from "./notice";
import { reviewStacked } from "./stacked";
import type { BoardCorners, BoardReadResult, Pixels, SquareReading } from "./types";
import {
    CLS,
    confirmCells,
    consistent,
    hasManyDoubts,
    LOW,
    sameGlyph,
    TOO_MANY,
} from "./verification";
import { boxToQuad, cutCells } from "./warp";

const GRID_MIN = 0.7,
    EDGE_MIN = 0.65,
    REREAD = 0.9;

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
// 書体が盤全体で合うときは、制約による連鎖が起きる前に分類器の食い違いを調べる。
export function disputedCells(prob: Float32Array, extra?: Float32Array) {
    const disputed: number[] = [],
        majors: number[] = [];
    let allStrong = true;
    if (!extra) return disputed;
    let count = 0,
        matched = 0;
    for (let i = 0; i < 81; i++) {
        const j = i * 29;
        if (prob[j + 28] >= 0.5) continue;
        count++;
        const aux = extra.subarray(j, j + 28);
        const high = Math.max(...aux);
        if (high >= 0.9) matched++;
        if (high < 0.95) allStrong = false;
        const main = prob.subarray(j, j + 29);
        const peak = Math.max(...main);
        const a = main.indexOf(peak),
            b = aux.indexOf(high);
        if (
            peak >= REREAD &&
            peak < 0.98 &&
            high >= 0.99 &&
            a !== b &&
            Math.floor(a / 14) === Math.floor(b / 14) &&
            a % 14 !== 7 &&
            b % 14 !== 7
        ) {
            if (main[b] >= 0.01) disputed.push(i);
            else if (high >= 0.999 && peak < 0.95 && (b % 14 === 5 || b % 14 === 6)) majors.push(i);
        }
    }
    if (matched < 5 || matched < 0.9 * count || disputed.length > 4) return [];
    // 通常CNNで1%未満の飛角は、全駒で書体が合う盤に1件だけ追加する。
    if (allStrong && count >= 20 && majors.length === 1 && disputed.length < 4)
        disputed.push(majors[0]);
    return disputed;
}
function refine(
    model: Model,
    cells: Float32Array,
    prob: Float32Array,
    conflicts: Map<number, string>,
    extra?: Float32Array,
) {
    const sz = 3 * 1024,
        idx = disputedCells(prob, extra),
        disputed = idx.length;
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
        // 高信頼同士の競合では、回転した通常CNNまで補助器の候補を強く支持して初めて平均する。
        if (n < disputed && extra) {
            const row = extra.subarray(i * 29, i * 29 + 28);
            const target = row.indexOf(Math.max(...row));
            const rotated = q[n * 29 + ((target + 14) % 28)];
            // 通常CNNで候補外だった飛角は、回転した通常CNNでも単独過半数が必要。
            if (prob[i * 29 + target] < 0.01 ? rotated <= 0.5 : rotated < 0.9) return;
            const original = prob.subarray(i * 29, i * 29 + 29);
            conflicts.set(i, CLS[original.indexOf(Math.max(...original))]);
        }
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

// Ryoko の最後のクラスは「他の書体・空き」。空きの確率として扱わない。
// 少数の似た駒では起動せず、元の判定が弱い升だけを見直す。
export function reviewRyoko(prob: Float32Array, extra: Float32Array) {
    let occupied = 0,
        confident = 0;
    const eligible: number[] = [];
    for (let j = 0; j < prob.length; j += 29) {
        if (prob[j + 28] >= 0.5) continue;
        occupied++;
        if (!(Math.max(...extra.subarray(j, j + 28)) >= 0.9)) continue;
        confident++;
        if (Math.max(...prob.subarray(j, j + 29)) < REREAD) eligible.push(j);
    }
    const original = decode(prob);
    if (!eligible.length || confident < 4 || confident < 0.6 * occupied) return original;
    const blended = prob.slice();
    for (const j of eligible) {
        for (let k = 0; k < 29; k++)
            blended[j + k] =
                0.15 * prob[j + k] + (k === 28 ? 0 : (0.85 * extra[j + k]) / (1 - extra[j + 28]));
    }
    const reviewed = decode(blended);
    // 制約による連鎖が対象外の升まで変える場合は、元の盤を維持する。
    if (reviewed.some((cell, i) => cell.piece !== original[i].piece && !eligible.includes(i * 29)))
        return original;
    reviewed.forEach((cell, i) => {
        if (original[i].doubtful || cell.piece !== original[i].piece) cell.doubtful = true;
    });
    return reviewed;
}

export interface ReviewTask {
    cells: Float32Array;
    steps: () => ReturnType<typeof reviewSteps>;
}
export function recognize(
    img: Pixels,
    model: Model,
    corners?: BoardCorners,
    specialist?: Model,
    wood?: Model,
    prepare?: (task: ReviewTask) => void,
): BoardReadResult {
    if (corners && !validFrame(corners)) return { ok: false, reason: "noBoard" };
    const frame = corners ? { corners, edge: true } : locate(img);
    if (!frame || img.width < 2 || img.height < 2) return { ok: false, reason: "noBoard" };
    let result = readFrame(img, frame.corners, model, specialist);
    let prior: SquareReading[] | undefined;
    // 手で指定された四隅・端が欠けた盤は動かさない。枠を変えるのは盤全体の尤度が2倍を超えた場合だけ。
    if (!corners && frame.edge && result.squares.some((s) => s.doubtful)) {
        const aligned = alignGrid(img, frame.corners);
        if (aligned) {
            const other = readFrame(img, aligned, model, specialist);
            if (
                other.score > result.score + Math.LN2 &&
                consistent(other.squares.map((s) => s.piece)) &&
                preservesKings(result.squares, other.squares, other.prob)
            ) {
                prior = result.squares;
                result = other;
            }
        }
    }
    const stacked = reviewStacked(result.cells, result.squares, result.prob, model);
    let squares = prior
        ? stacked
        : reviewGold(stacked, result.cells, result.prob, result.conflicts);
    for (const [i, original] of result.conflicts) {
        if (squares[i].piece !== original) squares[i].doubtful = true;
    }
    if (prior) {
        for (const [i, s] of squares.entries()) {
            if (s.piece !== prior[i].piece || result.squares[i].piece !== prior[i].piece)
                s.doubtful = true;
        }
    }
    const notice = hasNotice(result.cells);
    const obstructed = notice || hasEffect(result.cells);
    if (wood && !prior && !notice)
        squares = rereadWood(squares, result.cells, result.prob, wood, result.conflicts, stacked);
    // 案内に隠れた升は、ずらして読み直しても同じ誤りになる。読み直しで外した印を戻す。
    if (obstructed) for (const i of result.doubts) squares[i].doubtful = true;
    if (prepare && wood && !prior && !notice && frame.edge)
        prepare({
            cells: result.cells,
            steps: () =>
                reviewSteps(
                    squares,
                    result.prob,
                    stacked,
                    result.cells,
                    result.conflicts,
                    !obstructed,
                ),
        });
    return {
        ok: true,
        reading: {
            corners: result.corners,
            squares,
            obstructed,
            // 人が合わせた四隅がずれていると、駒の欠けた升も読み直しで空きに決まり、印だけでは気付けない。
            needsCheck:
                obstructed ||
                !frame.edge ||
                hasManyDoubts(squares) ||
                (corners !== undefined && result.doubts.length > TOO_MANY),
        },
    };
}

// 玉は消さない。低信頼の玉の位置だけ、別の枠で同じ側の玉が明瞭に読めた場合に再検討する。
export function preservesKings(
    before: SquareReading[],
    after: SquareReading[],
    prob: Float32Array,
) {
    return before.every((s, i) => {
        if (basePiece(s.piece) !== "K" || s.piece === after[i].piece) return true;
        if (!s.doubtful) return false;
        const next = after.findIndex((t) => t.piece === s.piece);
        return next >= 0 && prob[next * 29 + CLS.indexOf(s.piece)] >= 0.95;
    });
}

function readFrame(img: Pixels, corners: BoardCorners, model: Model, specialist?: Model) {
    const cells = cutCells(img, corners);
    const ryoko = specialist
        ? { layers: specialist, probabilities: new Float32Array(81 * 29) }
        : undefined;
    const conflicts = new Map<number, string>();
    const prob = refine(
        model,
        cells,
        infer(model, cells, 81, ryoko),
        conflicts,
        ryoko?.probabilities,
    );

    const raw = ryoko ? reviewRyoko(prob, ryoko.probabilities) : decode(prob);
    const original = reviewGlyphs(cells, prob, raw);
    const squares = confirmCells(
        cells,
        prob,
        original,
        (ids, style) => shifted(model, cells, ids, style ? specialist : undefined),
        ryoko?.probabilities,
    );
    const score = squares.reduce(
        (v, s, i) => v + Math.log(Math.max(1e-9, prob[i * 29 + CLS.indexOf(s.piece)])),
        0,
    );
    const doubts = original.flatMap(({ doubtful }, i) => (doubtful ? [i] : []));
    return { corners, squares, score, prob, cells, conflicts, doubts };
}

// 確認対象のみ。上下に1pxずらし、一方は180度回して先後を戻す。端は最寄りの画素を複製する。
function shifted(model: Model, cells: Float32Array, ids: number[], specialist?: Model) {
    const samples = new Float32Array(ids.length * 2 * 3072);
    ids.forEach((i, n) => {
        for (let ch = 0; ch < 3; ch++)
            for (let p = 0; p < 1024; p++) {
                const j = i * 3072 + ch * 1024;
                const q = p < 992 ? p + 32 : p;
                const dest = n * 3072 + ch * 1024 + p;
                samples[dest] = cells[j + q];
                samples[dest + ids.length * 3072] = cells[j + 1023 - q];
            }
    });
    const aux = specialist
        ? { layers: specialist, probabilities: new Float32Array(ids.length * 2 * 29) }
        : undefined;
    const main = infer(model, samples, ids.length * 2, aux);
    const preds = aux?.probabilities ?? main;
    const offset = new Float32Array(81 * 29 * 2);
    ids.forEach((i, n) => {
        for (let k = 0; k < 29; k++) {
            offset[i * 29 + k] = preds[n * 29 + k];
            offset[(i + 81) * 29 + k] =
                preds[(n + ids.length) * 29 + (k === 28 ? 28 : (k + 14) % 28)];
        }
    });
    return offset;
}

// 候補は元の2位の生駒に限定し、照合結果は別の升の根拠として使わない。
export function reviewGlyphs(cells: Float32Array, prob: Float32Array, squares: SquareReading[]) {
    const result = squares.slice();
    const remaining = missingPieces(squares.map((s) => s.piece));
    for (const [i, s] of squares.entries()) {
        if (!s.doubtful || !s.piece || s.choices[0] !== s.piece) continue;
        const first = CLS.indexOf(s.piece),
            second = CLS.indexOf(s.choices[1]);
        if (second < 0 || second === 28 || second % 14 >= 8 || prob[i * 29 + second] < 0.18)
            continue;
        const p = prob.subarray(i * 29, i * 29 + 29);
        if (p[first] >= LOW || p[first] !== Math.max(...p)) continue;
        const match = squares.some((other, j) => {
            const code = CLS.indexOf(other.piece);
            if (code !== second && code !== (second + 14) % 28) return false;
            const flip = code !== second;
            if (!other.doubtful && prob[j * 29 + code] >= LOW)
                return sameGlyph(cells, i, j, flip, 0.92);
            // 枚数超過で同一の誤読が訂正された場合は、同じ向きで2候補が一致する場合だけ使う。
            return (
                !flip &&
                remaining[basePiece(s.piece)] === 0 &&
                basePiece(s.piece) !== basePiece(other.piece) &&
                other.doubtful &&
                other.choices[0] === s.piece &&
                other.choices[1] === other.piece &&
                prob[j * 29 + code] >= 0.3 &&
                prob[j * 29 + first] > prob[j * 29 + code] &&
                sameGlyph(cells, i, j, false, 0.88)
            );
        });
        if (match) result[i] = { ...s, piece: s.choices[1] };
    }
    if (result.some((s, i) => s !== squares[i]) && !issues(result.map((s) => s.piece)).next().done)
        return squares;
    return result;
}

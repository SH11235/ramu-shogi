import { infer, type Model } from "./cnn";
import { goldGlyph } from "./goldGlyph";
import { darkLetter, hasBrownInk, letterColor } from "./ink";
import type { SquareReading } from "./types";
import { CLS, consistent, TOO_MANY } from "./verification";

// 一文字の金。周囲の木目・明暗の差を除くため、中央付近で正規化相互相関を測る。
const bytes = atob(goldGlyph);
const mask = Float32Array.from(
    { length: 288 },
    (_, i) => (bytes.charCodeAt(i >> 1) >> ((i & 1) * 4)) & 15,
);
const mean = mask.reduce((s, v) => s + v, 0) / mask.length;
const scale = Math.sqrt(mask.reduce((s, v) => s + (v - mean) ** 2, 0));
const glyph = mask.map((v) => (v - mean) / scale);

function match(cells: Float32Array, i: number, reverse: boolean) {
    const start = i * 3072;
    const ink = Float32Array.from({ length: 1024 }, (_, n) => {
        const p = start + (reverse ? 1023 - n : n);
        return 1 - (cells[p] + cells[p + 1024] + cells[p + 2048]) / 3;
    });
    let best = 0;
    for (let y = 4; y <= 10; y++)
        for (let x = 5; x <= 11; x++) {
            let sum = 0,
                sq = 0,
                dot = 0;
            for (let t = 0; t < 288; t++) {
                const v = ink[(y + (t >> 4)) * 32 + x + (t & 15)];
                sum += v;
                sq += v * v;
                dot += v * glyph[t];
            }
            const variance = sq - (sum * sum) / 288;
            if (variance > 1) best = Math.max(best, dot / Math.sqrt(variance));
        }
    return best;
}

// 金と成銀の二択だけを検査。照合結果を別の升の根拠にせず、訂正した升には印を付ける。
export function reviewGold(
    squares: SquareReading[],
    cells: Float32Array,
    prob: Float32Array,
    conflicts: ReadonlyMap<number, string>,
) {
    if (
        squares.filter((s) => s.doubtful).length > TOO_MANY ||
        !consistent(squares.map((s) => s.piece))
    )
        return squares;
    const ink = hasBrownInk(cells);
    const candidates = squares.flatMap((s, i) => {
        if (ink && !darkLetter(cells, i)) return [];
        if (conflicts.has(i) || !["G", "g", "+S", "+s"].includes(s.piece)) return [];
        const k = s.piece === "G" || s.piece === "+S" ? 4 : 18;
        const row = prob.subarray(i * 29, i * 29 + 29);
        if (row[k] + row[k + 7] < 0.75 || row[k] < 0.025 || row[k + 7] >= Math.fround(0.95))
            return [];
        return [{ i, k, score: match(cells, i, k === 18) }];
    });
    // ほかの金が書体を裏付ける場合だけ。印付きの駒や駒数制約で訂正された駒は根拠にしない。
    const anchors = candidates.filter(
        ({ i, k, score }) =>
            !squares[i].doubtful &&
            squares[i].piece === CLS[k] &&
            squares[i].choices[0] === CLS[k] &&
            prob[i * 29 + k] > prob[i * 29 + k + 7] &&
            score >= 0.56,
    );
    if (!anchors.length) return squares;
    const next = squares.slice();
    for (const { i, k, score } of candidates) {
        const s = squares[i],
            g = CLS[k];
        if (s.piece === g) {
            if (
                s.doubtful &&
                score >= 0.56 &&
                prob[i * 29 + k] >= 0.4 &&
                s.choices[0] === g &&
                prob[i * 29 + k] > prob[i * 29 + k + 7]
            )
                next[i] = { ...s, doubtful: false };
        } else if (
            score >= 0.6 &&
            s.choices.slice(0, 2).includes(g) &&
            (s.doubtful || (score >= 0.63 && anchors.some((a) => a.score >= 0.65)))
        ) {
            next[i] = {
                piece: g,
                doubtful: true,
                choices: [g, ...s.choices.filter((c) => c !== g)].slice(0, 3),
            };
        }
    }
    return consistent(next.map((s) => s.piece)) ? next : squares;
}

// 通常の読み取りが完了した後にだけ使う。金の判定を別の升の補正に伝播させない。
export function rereadWood(
    squares: SquareReading[],
    cells: Float32Array,
    prob: Float32Array,
    model: Model,
    conflicts: ReadonlyMap<number, string>,
    beforeGold: readonly SquareReading[] = squares,
) {
    const marks = squares.filter((s) => s.doubtful).length;
    if (marks > TOO_MANY || !consistent(squares.map((s) => s.piece))) return squares;
    let warmth = 0;
    for (let i = 0; i < cells.length; i += 3072)
        for (let j = i; j < i + 1024; j += 4) warmth += cells[j] - cells[j + 2048];
    if (warmth < 0.4 * 81 * 256) return squares;
    const ink = hasBrownInk(cells);
    if (!marks && !ink) return squares;
    const candidates = squares.flatMap((s, i) => {
        if (
            (!ink && beforeGold[i].piece !== s.piece) ||
            conflicts.has(i) ||
            !["G", "g", "+S", "+s"].includes(s.piece)
        )
            return [];
        const k = s.piece === "G" || s.piece === "+S" ? 4 : 18;
        const j = i * 29 + k;
        if (ink && !darkLetter(cells, i)) return [];
        if (
            prob[j + 7] >= Math.fround(0.95) ||
            prob[j] < (ink ? 0.01 : 0.025) ||
            prob[j] + prob[j + 7] < 0.65
        )
            return [];
        return [{ i, k, score: match(cells, i, k === 18), gold: s.piece === CLS[k] }];
    });
    // 見本は既に金と読めていた升に限定し、成銀同士を根拠にしない。
    const anchors = candidates.filter(
        ({ i, k, gold, score }) =>
            gold && !squares[i].doubtful && score >= 0.5 && prob[i * 29 + k] > prob[i * 29 + k + 7],
    );
    if (candidates.filter((c) => c.score >= 0.5).length < (ink ? 1 : 2)) return squares;
    const checks = candidates.filter(
        ({ i, score, gold }) =>
            (squares[i].doubtful || (ink && !gold)) &&
            score >= (ink ? 0.27 : 0.35) &&
            (gold || anchors.length > 0 || ink),
    );
    if (!checks.length) return squares;
    const { prediction, samples } = predictBoth(model, cells, checks);
    // 元から金だった別の升で、判定が確定済み、または追加CNNが正逆ともに
    // 強く支持することを確認する。訂正した金や今回の処理結果は使わない。
    const confirmedGold =
        ink &&
        (candidates.some(
            ({ i, k, gold, score }) =>
                gold && score >= 0.5 && beforeGold[i].piece === CLS[k] && !beforeGold[i].doubtful,
        ) ||
            checks.some(
                ({ i, k, gold, score }, n) =>
                    gold &&
                    score >= 0.5 &&
                    beforeGold[i].piece === CLS[k] &&
                    prediction[n * 58 + k] >= 0.8 &&
                    prediction[n * 58 + 29 + ((k + 14) % 28)] >= 0.8,
            ));
    const next = squares.slice();
    for (const [n, { i, k, score, gold }] of checks.entries()) {
        const normal = prediction[n * 58 + k],
            rotated = prediction[n * 58 + 29 + ((k + 14) % 28)];
        const upright = k === 4 ? normal : rotated;
        const mean = (normal + rotated) / 2;
        if (ink) {
            const s = squares[i];
            // 正逆が割れたときだけ切り出しを上下左右に1pxずつ動かす。
            const [a, b] =
                Math.min(normal, rotated) < 0.5
                    ? shiftedScores(
                          model,
                          samples.subarray(n * 6144, n * 6144 + 6144),
                          k,
                          normal,
                          rotated,
                      )
                    : [normal, rotated];
            if ((a + b) / 2 < 0.5 || Math.min(a, b) < 0.2) continue;
            if (score < 0.35 && Math.min(a, b) < 0.5) continue;
            if (gold) {
                if (beforeGold[i].piece === s.piece || Math.min(a, b) > 0.5)
                    next[i] = { ...s, doubtful: false };
            } else if (
                score >= 0.43 &&
                (a + b) / 2 >= 0.55 &&
                s.choices.includes(CLS[k]) &&
                confirmedGold
            ) {
                // 読み替えは必ず確認対象にする。元の成銀も候補に残す。
                const piece = CLS[k];
                next[i] = {
                    piece,
                    doubtful: true,
                    choices: [
                        piece,
                        s.piece,
                        ...s.choices.filter((c) => c !== piece && c !== s.piece),
                    ].slice(0, 3),
                };
            }
            continue;
        }
        // 正立側を重くする。変更時は両方向の支持と字形を要求する。
        if (mean <= 0.5 || upright < 0.55 || (upright + mean) / 2 < 0.75) continue;
        const s = squares[i];
        if (gold) {
            // 無印の見本がなければ、他の印付きの升は根拠にせず当該升の両方向で確認する。
            if (
                (anchors.length > 0 && prob[i * 29 + k + 7] < 0.75) ||
                Math.min(normal, rotated) > 0.85
            )
                next[i] = { ...s, doubtful: false };
        } else if (
            score >= 0.55 &&
            Math.min(normal, rotated) > 0.5 &&
            mean >= 0.8 &&
            s.choices.includes(CLS[k])
        ) {
            const piece = CLS[k];
            next[i] = {
                piece,
                doubtful: true,
                choices: [piece, ...s.choices.filter((c) => c !== piece)].slice(0, 3),
            };
        }
    }
    return consistent(next.map((s) => s.piece)) ? next : squares;
}

// 正逆それぞれ元の画像と4方向の平均を取る。端は最も近い画素で埋める。
function shiftedScores(
    model: Model,
    pair: Float32Array,
    k: number,
    normal: number,
    rotated: number,
) {
    return meanScores(infer(model, shifts(pair), 8), k, normal, rotated);
}
export function shifts(pair: Float32Array) {
    const stride = pair.length;
    const batch = new Float32Array(4 * stride);
    const offsets = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
    ];
    for (const [n, [dx, dy]] of offsets.entries()) {
        for (let c = 0; c < stride / 1024; c++)
            for (let y = 0; y < 32; y++)
                for (let x = 0; x < 32; x++) {
                    const px = Math.max(0, Math.min(31, x + dx)),
                        py = Math.max(0, Math.min(31, y + dy));
                    batch[n * stride + c * 1024 + y * 32 + x] = pair[c * 1024 + py * 32 + px];
                }
    }
    return batch;
}

function meanScores(p: Float32Array, k: number, normal: number, rotated: number) {
    for (let n = 0; n < 4; n++) {
        normal += p[n * 58 + k];
        rotated += p[n * 58 + 29 + ((k + 14) % 28)];
    }
    return [normal / 5, rotated / 5];
}

function predictBoth(model: Model, cells: Float32Array, checks: { i: number }[]) {
    const samples = pairs(cells, checks);
    return { prediction: infer(model, samples, checks.length * 2), samples };
}
function pairs(cells: Float32Array, checks: { i: number }[]) {
    const samples = new Float32Array(checks.length * 6144);
    checks.forEach(({ i }, n) => {
        samples.set(cells.subarray(i * 3072, i * 3072 + 3072), n * 6144);
        for (let c = 0; c < 3; c++)
            for (let p = 0; p < 1024; p++)
                samples[n * 6144 + 3072 + c * 1024 + p] = cells[i * 3072 + c * 1024 + 1023 - p];
    });
    return samples;
}

// 木目盤で残った金・成香・成桂・成銀の印だけを対象とする。別の推論で訂正した場合は印を残す。
export function reviewWars(
    squares: SquareReading[],
    prob: Float32Array,
    original: readonly SquareReading[],
    cells: Float32Array,
    model: Model,
    conflicts: ReadonlyMap<number, string>,
    allowPair = true,
) {
    const steps = reviewSteps(squares, prob, original, cells, conflicts, allowPair);
    let step = steps.next();
    while (!step.done) {
        const { indices, shifted } = step.value;
        const batch = pairs(
            cells,
            indices.map((i) => ({ i })),
        );
        step = steps.next(
            shifted ? infer(model, shifts(batch), 8) : infer(model, batch, indices.length * 2),
        );
    }
    return step.value;
}

export interface Query {
    indices: number[];
    shifted: boolean;
}
export function* reviewSteps(
    squares: SquareReading[],
    prob: Float32Array,
    original: readonly SquareReading[],
    cells: Float32Array,
    conflicts: ReadonlyMap<number, string>,
    allowPair = true,
): Generator<Query, SquareReading[], Float32Array> {
    const marks = squares.filter((s) => s.doubtful).length;
    if (
        !marks ||
        marks > TOO_MANY ||
        !hasBrownInk(cells) ||
        !consistent(squares.map((s) => s.piece))
    )
        return squares;
    const checks = squares.flatMap((s, i) => {
        if (!s.doubtful || conflicts.has(i)) return [];
        const kind = s.piece.toUpperCase();
        const usual =
            kind === "G" || kind === "+S" || (allowPair && (kind === "+L" || kind === "+N"));
        const lance =
            allowPair &&
            (kind === "+L" || kind === "L" || kind === "+P") &&
            (kind === "+L" || s.choices.includes(s.piece === kind ? "+L" : "+l"));
        if (!usual && !lance) return [];
        const color = letterColor(cells, i);
        if (!color) return [];
        const side = s.piece === kind ? 0 : 14;
        const row = i * 29 + side;
        // 似た字形の駒に確率が割れていても、向きや別種の駒に迷うときは保留する。
        const mass =
            prob[row + 4] + prob[row + 11] + (allowPair ? prob[row + 9] + prob[row + 10] : 0);
        // 赤い成香だけは香・と金に割れた分も含める。他の駒への変更には使わない。
        const lanceOnly = !usual || mass < 0.65;
        // 香・成香の読みが他の駒にも割れた場合は、通常CNNの上位に香系が
        // あるときだけ、後で切り出し位置をずらして照合する。
        const lanceMass = mass + prob[row + 1] + prob[row + 8];
        const splitLance = lanceOnly && lanceMass < 0.65;
        if (lanceOnly && (!lance || color !== "red" || prob[row + 9] < 0.1)) return [];
        if (
            splitLance &&
            (lanceMass < 0.5 ||
                prob[row + 1] >= 0.5 ||
                kind === "+P" ||
                original[i].piece !== s.piece ||
                Math.max(prob[row + 1], prob[row + 9]) <
                    Math.max(...prob.subarray(i * 29, i * 29 + 29)))
        )
            return [];
        return [{ i, side, color, lanceOnly, splitLance }];
    });
    if (!checks.length) return squares;
    const prediction = yield { indices: checks.map((c) => c.i), shifted: false };
    const next = squares.slice();
    for (const [n, { i, side, color, lanceOnly, splitLance }] of checks.entries()) {
        const s = squares[i];
        const start = n * 58;
        // 赤文字は成香・成桂・成銀を正逆で照合し、黒文字は金だけを認める。
        const normal = prediction.subarray(start, start + 29);
        const k = normal.indexOf(Math.max(...normal));
        if (lanceOnly && k !== side + 9) continue;
        if (
            color === "black"
                ? k !== side + 4
                : k !== side + 11 && !(allowPair && (k === side + 9 || k === side + 10))
        )
            continue;
        const piece = CLS[k];
        const row = prob.subarray(i * 29, i * 29 + 29);
        if (row.some((p, j) => j !== k && p >= Math.fround(0.95))) continue;
        const reverse = prediction[start + 29 + ((k + 14) % 28)];
        const confidence = Math.min(normal[k], reverse);
        const outside = piece !== s.piece && !s.choices.includes(piece);
        if (outside) {
            // 成銀が過半数に達せず、同じ向きの成桂が単独4位の場合だけ候補を広げる。
            if (
                k !== side + 10 ||
                s.piece !== CLS[side + 11] ||
                original[i].piece !== s.piece ||
                s.choices.length !== 3 ||
                !s.choices.includes(s.piece) ||
                !s.choices.includes(CLS[side + 9]) ||
                row[side + 11] >= 0.5 ||
                row[k] < 0.04 ||
                row.filter((p) => p > row[k]).length !== 3 ||
                row.filter((p) => p === row[k]).length !== 1 ||
                confidence < 0.999
            )
                continue;
        }
        if (outside || splitLance) {
            if (confidence < 0.995) continue;
            const scores = yield { indices: [i], shifted: true };
            if (!(Math.min(...meanScores(scores, k, normal[k], reverse)) >= 0.99)) continue;
        }
        // 前段で読み替えた駒は、文字色と別モデルの両方向が99.9%以上で一致したときだけ確定。
        const changed = original[i].piece !== s.piece;
        if (confidence >= (changed ? 0.999 : 0.98) && piece === s.piece)
            next[i] = { ...s, doubtful: false };
        else if (!changed && confidence >= 0.995 && piece !== s.piece)
            next[i] = {
                piece,
                doubtful: true,
                choices: [
                    piece,
                    s.piece,
                    ...s.choices.filter((c) => c !== piece && c !== s.piece),
                ].slice(0, 3),
            };
    }
    if (consistent(next.map((s) => s.piece))) return next;
    if (!allowPair) return squares;

    // 金を成銀に戻すと銀が5枚になるときだけ、同じ側の無印の成銀を検証する。
    // 他にも訂正があるときや相手が一意でないときは、盤ごと変更を取り消す。
    const changes = checks.filter(({ i }) => next[i].piece !== squares[i].piece);
    if (changes.length !== 1) return squares;
    const { i, side } = changes[0];
    const k = side + 11;
    if (
        next[i].piece !== CLS[k] ||
        squares[i].piece !== CLS[k - 7] ||
        !squares[i].choices.includes(squares[i].piece)
    )
        return squares;
    const silver = CLS[k],
        gold = CLS[k - 7];
    const partners = squares.flatMap((s, j) => {
        if (
            s.doubtful ||
            s.piece !== silver ||
            original[j].piece !== silver ||
            conflicts.has(j) ||
            !s.choices.includes(gold) ||
            !s.choices.includes(silver) ||
            !darkLetter(cells, j)
        )
            return [];
        const row = j * 29 + k;
        if (prob[row] >= Math.fround(0.95) || prob[row] + prob[row - 7] < 0.65) return [];
        return [{ i: j }];
    });
    if (partners.length !== 1) return squares;
    const j = partners[0].i;
    const p = yield { indices: [j], shifted: false };
    if (!(p[k - 7] >= 0.995 && p[29 + ((k - 7 + 14) % 28)] >= 0.995)) return squares;
    next[j] = {
        piece: gold,
        doubtful: true,
        choices: [
            gold,
            silver,
            ...squares[j].choices.filter((c) => c !== gold && c !== silver),
        ].slice(0, 3),
    };
    return consistent(next.map((s) => s.piece)) ? next : squares;
}

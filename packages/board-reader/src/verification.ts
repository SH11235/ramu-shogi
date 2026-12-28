import { basePiece, issues } from "./board";
import type { SquareReading } from "./types";
export const LOW = 0.75,
    TOO_MANY = 16;
/** 囲みが盤に合っていないことを疑うほど、確認の要る升が多い。 */
export const hasManyDoubts = (squares: readonly SquareReading[]) =>
    squares.filter(({ doubtful }) => doubtful).length > TOO_MANY;
/** 升の中の明暗の差がこれより小さければ、駒の形は写っていない。 */
const BLANK = 0.04;
/** 空き升の明るさとの差がこれより大きければ、何かに覆われている。 */
const COVERED = 0.1;
const KIND = ["P", "L", "N", "S", "G", "B", "R", "K", "+P", "+L", "+N", "+S", "+B", "+R"];
export const CLS = [...KIND, ...KIND.map((k) => k.toLowerCase()), ""];
// 同じ盤に描かれた駒の中央22pxを比較する。位置ずれは各軸2pxまで許容する。
// 明度・背景色の影響を抑えるため、RGB平均の正規化相互相関を使う。
export function sameGlyph(cells: Float32Array, i: number, j: number, flip: boolean, min: number) {
    const gray = (start: number, p: number) =>
        cells[start + p] + cells[start + p + 1024] + cells[start + p + 2048];
    const a = i * 3072,
        b = j * 3072;
    const count = 22 * 22;
    for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
            let sx = 0,
                sy = 0,
                xx = 0,
                yy = 0,
                xy = 0;
            for (let r = 5; r < 27; r++)
                for (let c = 5; c < 27; c++) {
                    const p = r * 32 + c,
                        q = p + dy * 32 + dx;
                    const x = gray(a, p),
                        y = gray(b, flip ? 1023 - q : q);
                    sx += x;
                    sy += y;
                    xx += x * x;
                    yy += y * y;
                    xy += x * y;
                }
            const vx = xx - (sx * sx) / count,
                vy = yy - (sy * sy) / count;
            if (vx > 1 && vy > 1 && xy - (sx * sy) / count >= min * Math.sqrt(vx * vy)) return true;
        }
    return false;
}

// 詰将棋や部分図では片方の玉がない場合がある。
export function consistent(board: string[]) {
    return [...issues(board)].every((v) => v.kind === "missingKing");
}
// 9割以上の駒で書体が強く一致し、残りも同じ駒を支持する場合。対象外クラスから空きを推測しない。
function verifyStyle(prob: Float32Array, extra: Float32Array, previous: SquareReading[]) {
    let pieces = 0;
    const checked = previous.map((s, i) => {
        const j = i * 29;
        const p = extra.subarray(j, j + 29);
        const high = Math.max(...p),
            k = p.indexOf(high);
        if (k === 28) return s.piece || prob[j + 28] < 0.5 ? null : s;
        // 枚数制約で空きに押し出された駒は、両分類器が「駒あり」を強く支持するときだけ再検査。
        const main = prob.subarray(j, j + 29);
        const displaced =
            !s.piece &&
            s.doubtful &&
            main[28] < 0.1 &&
            high >= 0.99 &&
            basePiece(CLS[k]) !== "K" &&
            main[k] >= 0.1 &&
            main[k] >= 0.75 * Math.max(...main) &&
            main.filter((v) => v > main[k]).length <= 1;
        if ((!s.piece && !displaced) || prob[j + 28] >= 0.5 || high < 0.95) {
            if (
                s.piece === CLS[k] &&
                prob[j + 28] < 0.5 &&
                (high >= 0.6 || (high >= 0.5 && prob[j + k] >= 0.95))
            )
                return { ...s };
            return null;
        }
        pieces++;
        const choices = [CLS[k], ...s.choices.filter((c) => c !== CLS[k])].slice(0, 3);
        return {
            piece: CLS[k],
            choices,
            doubtful: s.piece !== CLS[k] || (s.doubtful && high < 0.98),
        };
    });
    if (
        pieces < 5 ||
        checked.some((s) => !s) ||
        pieces < checked.filter((s) => s?.piece).length * 0.9
    )
        return;
    const all = checked.filter((s): s is SquareReading => s !== null);
    if (previous.some((s, i) => basePiece(s.piece) === "K" && s.piece !== all[i].piece)) return;
    if (consistent(all.map((s) => s.piece))) return all;
}

/** 升の中央の、明るさの平均と明暗の差。 */
function tone(cells: Float32Array, i: number) {
    let sum = 0,
        square = 0;
    for (let y = 5; y < 27; y++)
        for (let x = 5; x < 27; x++) {
            const j = i * 3072 + y * 32 + x;
            const g = (cells[j] + cells[j + 1024] + cells[j + 2048]) / 3;
            sum += g;
            square += g * g;
        }
    const mean = sum / 484;
    return { mean, contrast: Math.sqrt(Math.max(0, square / 484 - mean ** 2)) };
}

export function confirmCells(
    cells: Float32Array,
    prob: Float32Array,
    old: SquareReading[],
    readOffset: (ids: number[], style: boolean) => Float32Array,
    extra?: Float32Array,
) {
    const verified = extra && verifyStyle(prob, extra, old);
    if (verified && extra) {
        // 同じ補助分類器の出力だけで印を消さない。元の判定を覆すには、ずらした両画像でも一致が必要。
        const ids = verified.flatMap((s, i) =>
            s.piece && (old[i].doubtful || old[i].piece !== s.piece) ? [i] : [],
        );
        const confirmation = readOffset(ids, true);
        for (const i of ids) {
            const s = verified[i],
                j = i * 29 + CLS.indexOf(s.piece);
            const support = Math.min(confirmation[j], confirmation[j + 81 * 29]);
            if (old[i].piece !== s.piece) {
                const prior = prob[i * 29 + CLS.indexOf(old[i].piece)];
                // 駒数制約で元の首位を外したときは、通常分類器の強い支持も照合する。
                const restored =
                    old[i].doubtful &&
                    prob[j] >= 0.9 &&
                    extra[j] >= 0.99 &&
                    old[i].choices[0] === s.piece;
                if (
                    prior >= 0.98 ||
                    support < (restored ? 0.8 : 0.9) ||
                    (prior >= 0.9 && (support < 0.98 || extra[j] < 0.99))
                )
                    return old;
            }
            // 3通りとも同じ駒を支持し、うち2通りが特に明瞭な場合。
            // 別の駒への変更や、再読で首位が割れる場合には使わない。
            if (old[i].doubtful && old[i].piece === s.piece) {
                const strong = Math.max(confirmation[j], confirmation[j + 81 * 29]);
                if (support < 0.9) s.doubtful = true;
                const total = extra[j] + strong + support;
                // 三つの読みが全て高信頼、または片側のずれだけ弱くても盤上の同形駒が裏付ける。
                const repeated =
                    support >= 0.55 &&
                    strong >= 0.995 &&
                    extra[j] >= 0.995 &&
                    old.some(
                        (other, r) =>
                            r !== i &&
                            !other.doubtful &&
                            other.piece === s.piece &&
                            extra[r * 29 + CLS.indexOf(s.piece)] >= 0.99 &&
                            sameGlyph(cells, i, r, false, 0.91),
                    );
                if (
                    repeated ||
                    (support >= 0.9 && extra[j] >= 0.9 && total >= 2.85) ||
                    (support >= 0.65 && strong >= 0.97 && extra[j] >= 0.97 && total >= 2.65)
                )
                    s.doubtful = false;
            }
        }
        return verified;
    }
    const marks = old.filter((s) => s.doubtful).length;
    if (!marks || !consistent(old.map((s) => s.piece))) return old;
    const ids = old.flatMap((s, i) =>
        s.doubtful && Math.max(...prob.subarray(i * 29, i * 29 + 29)) < LOW ? [i] : [],
    );
    if (!ids.length || ids.length > 40) return old;
    const offset = readOffset(ids, false);
    const proposals = old.slice();
    const tones = old.map((_, i) => tone(cells, i));
    const contrast = tones.map((t) => t.contrast);
    const vacant = tones.flatMap(({ mean }, i) => (old[i].piece || old[i].doubtful ? [] : [mean]));
    const usual = vacant.sort((a, b) => a - b)[vacant.length >> 1];
    const isBlank = (i: number) =>
        contrast[i] < BLANK && usual !== undefined && Math.abs(tones[i].mean - usual) <= COVERED;
    const visible = old.filter((s, i) => s.piece && contrast[i] > 0.12).length;
    for (const [i, s] of old.entries()) {
        if (!s.doubtful) continue;
        const j = i * 29,
            p = prob.subarray(j, j + 29),
            k = CLS.indexOf(s.piece),
            peak = Math.max(...p);
        if (peak >= LOW) continue;
        const a = offset.subarray(j, j + 29),
            b = offset.subarray(j + 81 * 29, j + 81 * 29 + 29);
        const best = a.map((v, t) => (v + b[t]) / 2);
        const winner = best.indexOf(Math.max(...best));
        const second = CLS.indexOf(s.choices[1]);
        const changeTo = (t: number) => {
            proposals[i] = { ...s, piece: CLS[t] };
        };
        if (basePiece(s.piece) === "K") continue;
        // 2位の生駒がずらした画像で優位になり、同じ向きの駒もその判定を支持している。
        if (
            s.piece.startsWith("+") &&
            second < 28 &&
            second % 14 < 7 &&
            p[second] >= 0.2 &&
            winner === second &&
            best[second] > 0.55 &&
            best[k] < 0.25 &&
            old.some(
                (t, r) =>
                    t.piece === s.choices[1] &&
                    prob[r * 29 + second] > 0.4 &&
                    offset[r * 29 + second] + offset[r * 29 + second + 81 * 29] > 1.1 &&
                    sameGlyph(cells, i, r, false, 0.85),
            )
        ) {
            changeTo(second);
            continue;
        }
        if (s.piece && contrast[i] < BLANK && visible >= 8 && p[28] >= 0.2 && winner === 28) {
            changeTo(28);
            continue;
        }
        if (
            s.piece.startsWith("+") &&
            second % 14 < 7 &&
            second < 28 &&
            p[second] > 0.2 &&
            winner === second &&
            best[second] > 0.5 &&
            old.some(
                (t, r) =>
                    t.piece === CLS[(second + 14) % 28] &&
                    prob[r * 29 + ((second + 14) % 28)] > 0.5 &&
                    sameGlyph(cells, i, r, true, 0.95),
            )
        ) {
            changeTo(second);
            continue;
        }
        if (s.piece && p[k] < 0.5) {
            // 歩は同じ向き・同じ形の反復で裏付ける。駒数制約によって変化した升も検査する。
            let changed = false;
            for (const pawn of [0, 14]) {
                if (changed || k === pawn || p[pawn] < 0.04) continue;
                let matches = 0;
                for (const [r, t] of old.entries()) {
                    if (t.piece === CLS[pawn] && sameGlyph(cells, i, r, false, 0.9)) matches++;
                    if (matches >= 3) {
                        changeTo(pawn);
                        changed = true;
                        break;
                    }
                }
            }
            if (changed) continue;
        }
        if (
            s.piece.startsWith("+") &&
            s.choices[1] === s.piece.slice(1) &&
            p[second] > 0.15 &&
            winner === second
        ) {
            if (
                (best[second] > 0.45 && best[k] < 0.08) ||
                old.some(
                    (t, r) =>
                        t.piece === s.choices[1] &&
                        prob[r * 29 + second] > 0.55 &&
                        sameGlyph(cells, i, r, false, 0.95),
                )
            ) {
                changeTo(second);
                continue;
            }
        }
        const combined = p[k] + best[k];
        // 同形の駒が互いに同じ判定を支持し、再読でも候補の差が十分ある場合。
        if (
            s.piece &&
            !s.piece.startsWith("+") &&
            peak === p[k] &&
            winner === k &&
            combined >= 0.8 &&
            best.every((v, t) => t === k || (v + p[t]) * 1.8 < combined) &&
            old.some((other, r) => {
                const code = CLS.indexOf(other.piece);
                return (
                    r !== i &&
                    (code === k || code === (k + 14) % 28) &&
                    prob[r * 29 + code] > 0.45 &&
                    prob[r * 29 + code] === Math.max(...prob.subarray(r * 29, r * 29 + 29)) &&
                    sameGlyph(cells, i, r, code !== k, 0.88)
                );
            })
        ) {
            proposals[i] = { ...s, doubtful: false };
            continue;
        }

        // 案内に隠れた駒やぼけた駒は、ずらしても同じように空きと読む。追加の重みが無いときは、似た駒の誤りを
        // ずらした画像だけでは見分けられない。
        if (!extra || (!s.piece && !isBlank(i))) continue;
        if (
            winner === k &&
            peak === p[k] &&
            peak >= 0.35 &&
            combined >= 0.9 &&
            best.every((v, t) => {
                if (t === k || (v + p[t]) * (marks > TOO_MANY ? 5 : 3) < combined) return true;
                // 次点の駒だけを置くと違反になり、かつ複数の画像で首位が優位な場合に限る。
                if (marks > TOO_MANY || combined < 1.1 || (v + p[t]) * 1.5 >= combined)
                    return false;
                const trial = old.map((s) => s.piece);
                trial[i] = CLS[t];
                return !consistent(trial);
            })
        ) {
            proposals[i] = { ...s, doubtful: false };
        }
    }
    // 歩が余る場合、枚数制約で歩に変えられた駒を元に戻せるか確認する。
    const board = proposals.map((s) => s.piece);
    const [violation] = issues(board);
    if (violation?.kind === "tooMany" && violation.piece === "P") {
        const undo = violation.squares.filter((i) => {
            const s = old[i],
                first = s.choices[0];
            return (
                s.doubtful &&
                first &&
                basePiece(first) !== "P" &&
                s.piece === board[i] &&
                prob[i * 29 + CLS.indexOf(first)] > 0.35 &&
                prob[i * 29 + CLS.indexOf(s.piece)] < 0.05
            );
        });
        if (undo.length === 1) {
            const i = undo[0];
            board[i] = old[i].choices[0];
            proposals[i] = { ...old[i], piece: board[i] };
        }
    }
    return consistent(board) ? proposals : old;
}

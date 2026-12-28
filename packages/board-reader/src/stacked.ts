import { basePiece } from "./board";
import { infer, type Model } from "./cnn";
import { stackedGlyphs } from "./stackedGlyphs";
import type { SquareReading } from "./types";
import { CLS, consistent, LOW } from "./verification";

// 白地の棋譜図で縦書きの「成香」「成桂」「成銀」を区別する。
// 2書体の差は同一候補として集約し、先後を含む別の駒との差を測る。
const templates = stackedGlyphs.map((encoded) => {
    const bytes = atob(encoded);
    const a = Float32Array.from(
        { length: 26 * 26 },
        (_, i) => (bytes.charCodeAt(i >> 2) >> ((i & 3) * 2)) & 3,
    );
    const avg = a.reduce((sum, v) => sum + v, 0) / a.length;
    const scale = Math.sqrt(a.reduce((sum, v) => sum + (v - avg) ** 2, 0));
    return a.map((v) => (v - avg) / scale);
});
const pieces = ["+L", "+N", "+S", "+l", "+n", "+s"];

function match(cells: Float32Array, offset: number) {
    const ink = new Float32Array(1024);
    for (let j = 0; j < 1024; j++) {
        const p = offset + j;
        ink[j] = 1 - (cells[p] + cells[p + 1024] + cells[p + 2048]) / 3;
    }
    const scores = new Float32Array(6);
    const dx = new Int8Array(6),
        dy = new Int8Array(6);
    for (let y = 0; y <= 6; y++)
        for (let x = 0; x <= 6; x++) {
            let sum = 0,
                sq = 0;
            const dots = new Float32Array(12);
            for (let r = 0; r < 26; r++)
                for (let c = 0; c < 26; c++) {
                    const v = ink[(y + r) * 32 + x + c],
                        i = r * 26 + c;
                    sum += v;
                    sq += v * v;
                    for (let t = 0; t < 6; t++) {
                        dots[t] += templates[t][i] * v;
                        dots[t + 6] += templates[t][675 - i] * v;
                    }
                }
            const scale = Math.sqrt(Math.max(0, sq - (sum * sum) / 676));
            if (scale < 3) continue;
            for (let t = 0; t < 12; t++) {
                const k = (t % 3) + (t >= 6 ? 3 : 0);
                const value = dots[t] / scale;
                if (value > scores[k]) {
                    scores[k] = value;
                    dx[k] = x - 3;
                    dy[k] = y - 3;
                }
            }
        }
    const best = Math.max(...scores),
        k = scores.indexOf(best);
    scores[k] = 0;
    const gap = best - Math.max(...scores);
    if (best < 0.65 || gap < 0.05) return;
    return {
        piece: pieces[k],
        dx: dx[k],
        dy: dy[k],
        strong: best >= 0.7 && gap >= 0.1,
        close: gap < 0.085,
    };
}
// 「成」の下の一字だけを縦に2倍に伸ばし、元の向きと反転の両方で生駒を検査。
function readLower(
    model: Model,
    cells: Float32Array,
    offset: number,
    piece: string,
    dx = 0,
    dy = 0,
) {
    const samples = new Float32Array(2 * 3072);
    const flip = piece === piece.toLowerCase();
    for (let ch = 0; ch < 3; ch++) {
        const pixel = (p: number) => {
            const index = flip ? 1023 - p : p;
            const x = (index % 32) + dx,
                y = Math.floor(index / 32) + dy;
            if (x < 0 || x >= 32 || y < 0 || y >= 32) return 1;
            return cells[offset + ch * 1024 + y * 32 + x];
        };
        for (let i = 0; i < 1024; i++) {
            const y = Math.max(16, Math.min(31, 15.75 + Math.floor(i / 32) / 2));
            const j = Math.floor(y) * 32 + (i % 32);
            const d = y - Math.floor(y);
            const v = (1 - d) * pixel(j) + d * pixel(Math.min(992, j - (i % 32) + 32) + (i % 32));
            samples[ch * 1024 + i] = v;
            samples[3072 + ch * 1024 + 1023 - i] = v;
        }
    }
    const scores = infer(model, samples, 2);
    const k = CLS.indexOf(basePiece(piece));
    return {
        lo: Math.min(scores[k], scores[29 + 14 + k]),
        hi: Math.max(scores[k], scores[29 + 14 + k]),
    };
}

export function reviewStacked(
    cells: Float32Array,
    squares: SquareReading[],
    prob: Float32Array,
    model: Model,
) {
    // ずらした画像だけで印が外れた升にも、元の分類が低信頼なら縦書きを照合する。
    const candidates = squares.map(
        (s, i) =>
            Boolean(s.piece) &&
            basePiece(s.piece) !== "K" &&
            Math.max(...prob.subarray(i * 29, i * 29 + 29)) < LOW,
    );
    const count = candidates.filter(Boolean).length;
    if (!count || count > 10) return squares;
    // 太字では白い画素が減るため、空き升から図全体の背景も確認する。
    let blank = 0;
    for (const [i, s] of squares.entries()) {
        if (s.piece || s.doubtful) continue;
        const j = i * 3072 + 16 * 32 + 16;
        if (Math.min(cells[j], cells[j + 1024], cells[j + 2048]) > 0.95) blank++;
    }
    if (blank < 12) return squares;
    const next = squares.map((s, i) => {
        if (!candidates[i]) return s;
        const offset = i * 3072;
        let white = 0;
        for (let p = offset; p < offset + 1024; p++) {
            if (Math.min(cells[p], cells[p + 1024], cells[p + 2048]) > 0.95) white++;
        }
        if (white < 160) return s;
        const hit = match(cells, offset);
        if (!hit || (!s.doubtful && (!hit.strong || hit.piece === s.piece))) return s;
        const support = readLower(model, cells, offset, hit.piece);
        // 照合時のずれを戻した画像でも下の字を読む。片方だけの強い支持では印を外さない。
        const shifted = hit.dx !== 0 || hit.dy !== 0;
        const centered =
            shifted && (!hit.strong || support.lo < 0.9)
                ? readLower(model, cells, offset, hit.piece, hit.dx, hit.dy)
                : undefined;
        const agrees = (p: typeof support) =>
            p.lo >= 0.5 && (p.hi >= 0.9 || (!hit.close && p.lo >= 0.55));
        if (!agrees(support) && !(hit.strong && centered && agrees(centered) && support.hi >= 0.75))
            return s;
        const confirmed =
            s.doubtful &&
            ((hit.strong && support.lo >= 0.9) ||
                (centered !== undefined &&
                    !hit.close &&
                    support.lo >= 0.6 &&
                    support.hi >= 0.9 &&
                    centered.lo >= 0.9));
        const choices = [hit.piece, ...s.choices.filter((c) => c !== hit.piece)].slice(0, 3);
        return { piece: hit.piece, doubtful: !confirmed, choices };
    });
    return consistent(next.map((s) => s.piece)) ? next : squares;
}

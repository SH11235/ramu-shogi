import { beforeEach, expect, it, vi } from "vitest";
import { infer } from "./cnn";
import { recognize } from "./recognize";
import type { BoardCorners, Pixels } from "./types";

vi.mock("./cnn", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./cnn")>()),
    infer: vi.fn(),
}));

const CORNERS: BoardCorners = [
    [16, 16],
    [304, 16],
    [304, 304],
    [16, 304],
];
/** 案内の帯が掛かる段。 */
const [BAND_TOP, BAND_BOTTOM] = [16 + 4 * 32, 16 + 6 * 32];

/** 駒の無い盤。`notice` なら、中央に白い文字の入った暗い帯が重なる。 */
function board(notice: boolean): Pixels {
    const data = new Uint8ClampedArray(320 * 320 * 4).fill(255);
    for (let y = 0; y < 320; y++)
        for (let x = 0; x < 320; x++) {
            const inside = Math.min(x, y) >= 16 && Math.max(x, y) <= 304;
            const p = 4 * (y * 320 + x);
            if (inside && (x % 32 === 16 || y % 32 === 16)) data.fill(0, p, p + 3);
            if (notice && y >= BAND_TOP && y < BAND_BOTTOM) {
                // 2 筋と 8 筋にだけ文字を置き、間の升には何も写さない。
                const lettered = (x > 52 && x < 76) || (x > 244 && x < 268);
                data.fill(lettered && y % 32 > 24 ? 255 : 80, p, p + 3);
            }
        }
    return { width: 320, height: 320, data };
}

/** `doubted` の升だけ、180 度回しても空きかどうかに迷い、位置をずらすと空きと言い切る。 */
let doubted: number[] = [];
beforeEach(() => {
    vi.mocked(infer).mockImplementation((_model, _cells, count = 81) => {
        const prob = new Float32Array(count * 29);
        const rows = count === 81 ? doubted : count === doubted.length ? [...doubted.keys()] : [];
        for (let i = 0; i < count; i++) prob[i * 29 + 28] = 1;
        for (const i of rows) {
            prob[i * 29 + 28] = 0.74;
            prob[i * 29 + (count === 81 ? 0 : 14)] = 0.26;
        }
        return prob;
    });
});
function read(notice: boolean, corners?: BoardCorners) {
    const result = recognize(board(notice), [], corners, []);
    if (!result.ok) throw Error(result.reason);
    return result.reading;
}

it("案内が重なっていれば、読み直しで外した印を戻し、確認を求める", () => {
    doubted = [40, 60];
    const clear = read(false, CORNERS);
    expect(clear).toMatchObject({ obstructed: false, needsCheck: false });
    expect(clear.squares.filter(({ doubtful }) => doubtful)).toHaveLength(0);
    const covered = read(true, CORNERS);
    expect(covered).toMatchObject({ obstructed: true, needsCheck: true });
    expect(covered.squares.flatMap(({ doubtful }, i) => (doubtful ? [i] : []))).toEqual(doubted);
});

it("人が合わせた四隅で迷った升が多ければ、読み直しで印が消えても、囲みを確かめてもらう", () => {
    doubted = Array.from({ length: 17 }, (_, i) => i);
    const fitted = read(false, CORNERS);
    expect(fitted.squares.some(({ doubtful }) => doubtful)).toBe(false);
    expect(fitted.needsCheck).toBe(true);
    // 自動で見つけた枠は、盤の線に合っている。
    expect(read(false).needsCheck).toBe(false);
    doubted = doubted.slice(1);
    expect(read(false, CORNERS).needsCheck).toBe(false);
});

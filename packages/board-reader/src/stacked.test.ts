import { expect, it, vi } from "vitest";
import { infer } from "./cnn";
import { recognize } from "./recognize";
import { reviewStacked } from "./stacked";
import { stackedGlyphs } from "./stackedGlyphs";

vi.mock("./cnn", () => ({ infer: vi.fn() }));

function sample(reverse = false, dx = 0) {
    const cells = new Float32Array(81 * 3072).fill(1);
    const glyph = atob(stackedGlyphs[2]);
    for (let i = 0; i < 676; i++) {
        const ink = (glyph.charCodeAt(i >> 2) >> ((i & 3) * 2)) & 3;
        const p = (Math.floor(i / 26) + 3) * 32 + (i % 26) + 3 + dx;
        for (let c = 0; c < 3; c++)
            cells[40 * 3072 + c * 1024 + (reverse ? 1023 - p : p)] = 1 - ink / 3;
    }
    const prob = new Float32Array(81 * 29);
    const old = Array.from({ length: 81 }, (_, i) => ({
        piece: i === 40 ? "G" : "",
        doubtful: i === 40,
        choices: ["G", "S", "P"],
    }));
    const scores = new Float32Array(58);
    scores[3] = scores[29 + 17] = 0.98;
    vi.mocked(infer).mockReturnValue(scores);
    return { old, prob, scores, read: () => reviewStacked(cells, old, prob, []) };
}

it("縦書きと下の一字が先後両方で一致した成銀を選ぶ", () => {
    for (const reverse of [false, true]) {
        const { read, old, scores } = sample(reverse);
        const piece = reverse ? "+s" : "+S";
        expect(read()[40]).toEqual({ piece, choices: [piece, "G", "S"], doubtful: false });
        scores[3] = 0.7;
        expect(read()[40]).toMatchObject({ piece, doubtful: true });
        scores[3] = 0.1;
        expect(read()[40]).toBe(old[40]);
    }
});

it("高信頼の駒や玉、枚数違反になる候補は変更しない", () => {
    const { old, prob, read } = sample();
    prob[40 * 29 + 4] = 0.91;
    expect(read()[40]).toBe(old[40]);
    prob.fill(0);
    old[40].piece = "K";
    expect(read()[40]).toBe(old[40]);
    old[40].piece = "G";
    for (let j = 0; j < 4; j++) old[j].piece = "s";
    expect(read()[40]).toBe(old[40]);
});

it("3px ずれた成銀の下の字を補正前後で読み、先後を取り違えない", () => {
    for (const reverse of [false, true]) {
        const { read, scores } = sample(reverse, 3);
        const weak = scores.slice();
        weak[3] = 0.72;
        vi.mocked(infer).mockReturnValueOnce(weak);
        expect(read()[40]).toMatchObject({ piece: reverse ? "+s" : "+S", doubtful: false });
        vi.mocked(infer).mockReturnValue(weak);
        expect(read()[40].doubtful).toBe(true);
    }
});

it("印が外れていた低信頼の金を縦書きで訂正したら印を戻す", () => {
    const { old, prob, read } = sample();
    old[40].doubtful = false;
    prob[40 * 29 + 4] = 0.6;
    expect(read()[40]).toMatchObject({ piece: "+S", doubtful: true });
    prob[40 * 29 + 4] = 0.99;
    expect(read()[40]).toBe(old[40]);
});

it("通常CNNの金を制約前の再読で歩に変更した場合、補助再読が一致しても印を残す", () => {
    const main = new Float32Array(81 * 29);
    for (let i = 0; i < 81; i++) main[i * 29 + 28] = 1;
    for (const [i, k] of [
        [4, 21],
        [76, 7],
        [54, 0],
        [55, 0],
        [56, 0],
        [57, 0],
    ]) {
        main[i * 29 + 28] = 0;
        main[i * 29 + k] = 1;
    }
    const aux = main.slice();
    main[57 * 29] = 0.03;
    main[57 * 29 + 4] = 0.97;
    vi.mocked(infer).mockImplementation((_model, _cells, n = 81, style) => {
        if (n === 81) {
            style?.probabilities.set(aux);
            return main.slice();
        }
        const out = new Float32Array(n * 29);
        if (n === 1) {
            out[14] = 0.92;
            out[18] = 0.08;
        } else {
            out[0] = out[29 + 14] = 1;
            style?.probabilities.set(out);
        }
        return out;
    });
    const r = recognize(
        { width: 300, height: 300, data: new Uint8ClampedArray(300 * 300 * 4) },
        [],
        [
            [0, 0],
            [288, 0],
            [288, 288],
            [0, 288],
        ],
        [],
    );
    expect(r.ok && r.reading.squares[57]).toMatchObject({ piece: "P", doubtful: true });
});

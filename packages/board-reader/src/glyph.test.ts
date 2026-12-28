import { expect, it } from "vitest";
import { decode, reviewGlyphs } from "./recognize";

function fixture() {
    const prob = new Float32Array(81 * 29);
    const cells = new Float32Array(81 * 3072);
    const set = (i: number, k: number, second = 28, weight = 1) => {
        prob.fill(0, 29 * i, 29 * i + 29);
        prob[29 * i + second] = 1 - weight;
        prob[29 * i + k] = weight;
    };
    for (let i = 0; i < 81; i++) set(i, 28);
    set(4, 21);
    set(76, 7);
    const glyph = (i: number, flip = false) => {
        for (let p = 0; p < 1024; p++) cells[i * 3072 + (flip ? 1023 - p : p)] = Math.sin(p * p);
    };
    return { prob, cells, set, glyph, read: () => reviewGlyphs(cells, prob, decode(prob)) };
}

it("逆向きの駒と照合し、元の候補順と確認印を保つ", () => {
    const { set, glyph, read } = fixture();
    set(1, 26, 16, 0.68);
    set(79, 2);
    glyph(1);
    expect(read()[1].piece).toBe("+b");
    glyph(79, true);
    expect(read()[1]).toEqual({ piece: "n", choices: ["+b", "n", "P"], doubtful: true });
    set(1, 26, 16, 0.79);
    expect(read()[1].piece).toBe("+b");
    set(1, 26, 16, 0.68);
    set(79, 2, 4, 0.68);
    expect(read()[1].piece).toBe("+b");
});

it("同じ誤読が駒数超過で訂正された場合だけ弱い根拠を使う", () => {
    const { set, glyph, read } = fixture();
    for (const i of [12, 13, 14]) set(i, 3);
    set(55, 11, 4, 0.6);
    set(64, 11, 4, 0.69);
    glyph(55);
    glyph(64);
    expect(read()[64]).toMatchObject({ piece: "G", doubtful: true });
    set(14, 28);
    expect(read()[64].piece).toBe("+S");
});

it("照合によって二歩になる場合は変更を破棄する", () => {
    const { set, glyph, read } = fixture();
    set(45, 0);
    set(54, 1, 0, 0.6);
    glyph(45);
    glyph(54);
    expect(read()[54].piece).toBe("L");
});

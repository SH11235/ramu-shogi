import { expect, it } from "vitest";
import { alignGrid } from "./align";
import { decode, disputedCells, preservesKings } from "./recognize";
import { confirmCells } from "./verification";

/** どの駒も、補助分類器の知る書体と合わない。 */
const OTHER_STYLE = new Float32Array(81 * 29);
function fixture() {
    const prob = new Float32Array(81 * 29);
    const cells = new Float32Array(81 * 3072);
    function set(i: number, k: number, alt = 28, w = 1) {
        prob.fill(0, 29 * i, 29 * i + 29);
        prob[29 * i + alt] = 1 - w;
        prob[29 * i + k] = w;
    }
    for (let i = 0; i < 81; i++) set(i, 28);
    set(4, 21);
    set(76, 7);
    set(54, 0);
    set(55, 0);
    set(56, 0);
    set(57, 0);
    const shift = new Float32Array(81 * 29 * 2);
    function shifted(i: number, k: number, probability = 1) {
        shift[29 * i + k] = probability;
        shift[29 * (i + 81) + k] = probability;
    }
    const read = (extra?: Float32Array) =>
        confirmCells(cells, prob, decode(prob), () => shift, extra);
    return { prob, cells, set, read, shifted, shift };
}

it("盤線が一部しかない画像は四隅を動かさない", () => {
    const data = new Uint8ClampedArray(200 * 200 * 4).fill(255);
    const quad = [
        [10, 10],
        [190, 10],
        [190, 187],
        [10, 187],
    ] as const;
    const img = { width: 200, height: 200, data };
    expect(alignGrid(img, quad)).toBeUndefined();
    for (let y = 10; y <= 190; y += 20) data.fill(0, 4 * y * 200, 4 * (y + 1) * 200);
    expect(alignGrid(img, quad)?.[2][1]).toBeCloseTo(190.5);
});

it("読み直しで首位が入れ替わるときは確認を求める", () => {
    const { set, shifted, read } = fixture();
    set(57, 0, 3, 0.6);
    shifted(57, 3);
    expect(read()[57]).toMatchObject({ piece: "P", doubtful: true });
});

it("駒種と確率差の両方が再読で裏付けられたら印を外す", () => {
    const { set, shifted, read } = fixture();
    set(57, 0, 3, 0.7);
    shifted(57, 0, 0.98);
    shifted(57, 3, 0.02);
    expect(read(OTHER_STYLE)[57]).toMatchObject({ piece: "P", doubtful: false });
    // 書体の補助分類器を取れていなければ、似た駒の誤りを見分けられない。
    expect(read()[57]).toMatchObject({ piece: "P", doubtful: true });
});

it("空きと読んだ升は、ほかの空き升と同じく何も写っていないときだけ印を外す", () => {
    const { cells, set, shifted, read } = fixture();
    set(30, 28, 4, 0.7);
    shifted(30, 28);
    expect(read(OTHER_STYLE)[30]).toMatchObject({ piece: "", doubtful: false });
    for (let p = 0; p < 3072; p++) cells[30 * 3072 + p] = p % 2 ? 0 : 0.1;
    expect(read(OTHER_STYLE)[30]).toMatchObject({ piece: "", doubtful: true });
    // 一様でも、ほかの空き升と明るさが違えば、何かに覆われている。
    cells.fill(0.5, 30 * 3072, 31 * 3072);
    expect(read(OTHER_STYLE)[30]).toMatchObject({ piece: "", doubtful: true });
});

it("比べられる空き升が無ければ、空きと読んだ升の印を残す", () => {
    const { cells, prob, set, shifted, shift } = fixture();
    set(30, 28, 4, 0.7);
    shifted(30, 28);
    const old = decode(prob);
    const read = () => confirmCells(cells, prob, old, () => shift, OTHER_STYLE)[30].doubtful;
    expect(read()).toBe(false);
    for (const s of old) if (!s.piece) s.doubtful = true;
    expect(read()).toBe(true);
});

it("低信頼の升は同じ駒の反復から見直す。二歩は許さない", () => {
    const { cells, set, read, prob } = fixture();
    for (const i of [54, 55, 56, 57])
        for (let p = 0; p < 1024; p++) cells[i * 3072 + p] = Math.sin(p * p);
    set(57, 4, 0, 0.45);
    prob[57 * 29] = 0.3;
    prob[57 * 29 + 1] = 0.25;
    expect(read()[57]).toMatchObject({ piece: "P", doubtful: true });
    set(48, 0);
    expect(read()[57].piece).toBe("G");
});

it("追加分類器だけが高信頼でも元のほぼ確実な駒や玉を上書きしない", () => {
    const { set, prob, shifted, read } = fixture();
    const aux = prob.slice();
    set(57, 4, 0, 0.99);
    shifted(57, 0);
    expect(read(aux)[57].piece).toBe("G");
    set(57, 4, 0, 0.92);
    expect(read(aux)[57]).toMatchObject({ piece: "P", doubtful: true });
    aux[76 * 29 + 7] = 0;
    aux[76 * 29 + 4] = 1;
    expect(read(aux)[76].piece).toBe("K");
});

it("書体の再検算で補助分類器とずらした駒が相反すれば確認印を維持する", () => {
    const { set, prob, shifted, read } = fixture();
    const aux = prob.slice();
    set(57, 0, 4, 0.62);
    shifted(57, 4);
    expect(read(aux)[57].doubtful).toBe(true);
});

it("別枠での玉の消失や高信頼の玉の移動を許さない", () => {
    const { set, prob } = fixture();
    const before = decode(prob);
    set(76, 28);
    expect(preservesKings(before, decode(prob), prob)).toBe(false);
    set(75, 7);
    expect(preservesKings(before, decode(prob), prob)).toBe(false);
    before[76].doubtful = true;
    expect(preservesKings(before, decode(prob), prob)).toBe(true);
    set(75, 7, 4, 0.8);
    expect(preservesKings(before, decode(prob), prob)).toBe(false);
});

it("非対応書体の判定を空き升の裏付けにしない", () => {
    const { set, prob, shifted, read } = fixture();
    const aux = prob.slice();
    set(30, 28, 4, 0.6);
    shifted(30, 28);
    expect(read(aux)[30].doubtful).toBe(true);
});

it("駒が同じで3回とも支持するときだけ片側の再読の揺れを許す", () => {
    const { set, prob, shift, read } = fixture();
    const aux = prob.slice();
    set(57, 0, 4, 0.62);
    shift[57 * 29] = 0.99;
    const j = (81 + 57) * 29;
    shift[j] = 0.75;
    shift[j + 4] = 0.25;
    expect(read(aux)[57].doubtful).toBe(false);
    shift[j] = 0.48;
    shift[j + 4] = 0.52;
    expect(read(aux)[57].doubtful).toBe(true);
});

it("制約により空きになった駒の復元には駒の有無と再読の一致が必要", () => {
    const { prob } = fixture();
    const aux = prob.slice();
    const old = decode(prob);
    old[57] = { piece: "", choices: ["P", "G", ""], doubtful: true };
    const read = () =>
        confirmCells(
            new Float32Array(81 * 3072),
            prob,
            old,
            () => {
                const r = new Float32Array(2 * 81 * 29);
                r[57 * 29] = r[(57 + 81) * 29] = 0.85;
                return r;
            },
            aux,
        );
    expect(read()[57]).toMatchObject({ piece: "P", doubtful: true });
    prob[57 * 29] = 0.88;
    prob[57 * 29 + 28] = 0.12;
    expect(read()[57].piece).toBe("");
});

it("低めの書体一致も両側の再読が明瞭なら確認する。入力を変更しない", () => {
    const { prob, set, shift, shifted } = fixture();
    const aux = prob.slice();
    aux[57 * 29] = 0.94;
    aux[57 * 29 + 28] = 0.06;
    set(57, 0, 4, 0.65);
    shifted(57, 0, 0.99);
    const old = decode(prob);
    const result = confirmCells(new Float32Array(81 * 3072), prob, old, () => shift, aux);
    expect(result[57].doubtful).toBe(false);
    expect(old[57].doubtful).toBe(true);
});

it("制約で空きになった升に通常分類器が支持しない別の駒を追加しない", () => {
    const { prob, shift, shifted } = fixture();
    const old = decode(prob);
    old[57] = { piece: "", choices: ["P", "G", ""], doubtful: true };
    const aux = prob.slice();
    aux[57 * 29] = 0;
    aux[57 * 29 + 3] = 1;
    shifted(57, 3);
    const read = () => confirmCells(new Float32Array(81 * 3072), prob, old, () => shift, aux);
    expect(read()[57].piece).toBe("");
    old[57].choices = ["P", "S", ""];
    expect(read()[57].piece).toBe("");
    // 表示候補に補助器の出力が混ざっても、通常CNNの3位以下は採用しない。
    prob[57 * 29] = 0.35;
    prob[57 * 29 + 4] = 0.34;
    prob[57 * 29 + 3] = 0.31;
    expect(read()[57].piece).toBe("");
    prob[57 * 29 + 4] = 0;
    prob[57 * 29] = 0.52;
    prob[57 * 29 + 3] = 0.48;
    expect(read()[57]).toMatchObject({ piece: "S", doubtful: true });
});

it("同じ形の歩があっても通常分類器の金を歩に変えるときは印を付ける", () => {
    const { cells, prob, set, shifted, read } = fixture();
    const aux = prob.slice();
    set(57, 4, 0, 0.97);
    shifted(57, 0);
    for (const i of [54, 57]) for (let j = 0; j < 1024; j++) cells[i * 3072 + j] = Math.sin(j * j);
    expect(read(aux)[57]).toMatchObject({ piece: "P", doubtful: true });
});

it("制約前の再読は盤全体で書体が合い、同じ側の駒種が競合した場合に限る", () => {
    const { prob, set } = fixture();
    const aux = prob.slice();
    set(57, 4, 0, 0.92);
    expect(disputedCells(prob, aux)).toEqual([57]);
    expect(disputedCells(prob)).toEqual([]);
    for (const k of [7, 14, 21]) {
        set(57, k, 0, 0.92);
        expect(disputedCells(prob, aux)).toEqual([]);
    }
    set(57, 4, 0, 0.99);
    expect(disputedCells(prob, aux)).toEqual([]);
    set(57, 4, 0, 0.92);
    aux[54 * 29] = 0.7;
    expect(disputedCells(prob, aux)).toEqual([]);
    aux[54 * 29] = 1;
    for (let i = 53; i < 57; i++) {
        set(i, 4, 0, 0.92);
        aux[i * 29] = 1;
        aux[i * 29 + 28] = 0;
    }
    expect(disputedCells(prob, aux)).toEqual([]);
});

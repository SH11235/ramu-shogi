import { expect, it } from "vitest";
import { reviewGold } from "./gold";
import { goldGlyph } from "./goldGlyph";
import { decode, disputedCells } from "./recognize";

function sample(reverse = false) {
    const cells = new Float32Array(81 * 3072).fill(1),
        prob = new Float32Array(81 * 29);
    for (let i = 0; i < 81; i++) prob[29 * i + 28] = 1;
    const bytes = atob(goldGlyph);
    const k = reverse ? 18 : 4;
    for (const i of [40, 41]) {
        const j = i * 29;
        prob[j + 28] = 0;
        prob[j + k] = i === 40 ? 0.1 : 0.9;
        prob[j + k + 7] = 1 - prob[j + k];
        for (let t = 0; t < 288; t++) {
            const ink = (bytes.charCodeAt(t >> 1) >> ((t & 1) * 4)) & 15;
            const p = ((t >> 4) + 7) * 32 + 8 + (t & 15);
            for (let ch = 0; ch < 3; ch++)
                cells[i * 3072 + ch * 1024 + (reverse ? 1023 - p : p)] = 1 - ink / 15;
        }
    }
    const old = decode(prob);
    const conflicts = new Map<number, string>();
    return { old, cells, prob, conflicts, run: () => reviewGold(old, cells, prob, conflicts) };
}
it("金の書体と向きを照合し、成銀から訂正したときは必ず印を付ける", () => {
    for (const reverse of [true, false]) {
        const { run, old, cells, conflicts } = sample(reverse);
        expect(run()[40]).toMatchObject({ piece: reverse ? "g" : "G", doubtful: true });
        expect(old[40].doubtful).toBe(false);
        conflicts.set(40, "G");
        expect(run()[40]).toBe(old[40]);
        conflicts.clear();
        cells.fill(1, 40 * 3072, 41 * 3072);
        expect(run()[40]).toBe(old[40]);
    }
});
it("印付き同士での裏付け、通常首位と異なる金の印の除去、5枚目の金を禁止する", () => {
    const { old, run, prob } = sample();
    old[41].doubtful = true;
    expect(run()[40]).toBe(old[40]);
    old[41].doubtful = false;
    for (const i of [42, 43, 44]) old[i] = { piece: "g", doubtful: false, choices: ["g"] };
    expect(run()[40]).toBe(old[40]);
    old[44] = { piece: "", doubtful: false, choices: [""] };
    old[40] = { piece: "G", doubtful: true, choices: ["+S", "G"] };
    expect(run()[40].doubtful).toBe(true);
    old[40].choices = ["G", "+S"];
    prob[40 * 29 + 4] = 0.57;
    prob[40 * 29 + 11] = 0.43;
    expect(run()[40].doubtful).toBe(false);
});
it("通常1%未満の大駒は全駒の書体が合う1件だけを再読し、既存の競合を押し出さない", () => {
    const prob = new Float32Array(81 * 29);
    for (let i = 0; i < 81; i++) prob[i * 29 + (i < 25 ? 3 : 28)] = 1;
    const extra = prob.slice();
    for (const i of [1, 2]) {
        prob[29 * i + 3] = 0.92;
        prob[29 * i + 6] = 0.004;
        prob[29 * i + 4] = 0.076;
        extra[29 * i + 3] = 0;
        extra[29 * i + 6] = 1;
        expect(disputedCells(prob, extra)).toEqual(i === 1 ? [1] : []);
    }
    extra[2 * 29 + 6] = 0;
    extra[2 * 29 + 4] = 1;
    extra[3 * 29 + 3] = 0.93;
    expect(disputedCells(prob, extra)).toEqual([2]);
});

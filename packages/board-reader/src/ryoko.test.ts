import { expect, it } from "vitest";
import { infer, parseModel, parseRyoko } from "./cnn";
import weights from "./model.bin?url&inline";
import { decode, reviewRyoko } from "./recognize";
import specialist from "./ryoko.bin?url&inline";

it("補助分類器は通常の推論結果に干渉しない", async () => {
    const main = await (await fetch(weights)).arrayBuffer();
    const aux = await (await fetch(specialist)).arrayBuffer();
    expect(() => parseRyoko(main)).toThrow();
    expect(() => parseRyoko(aux.slice(0, -1))).toThrow();
    const model = parseModel(main);
    const cells = new Float32Array(3 * 32 * 32);
    const probabilities = new Float32Array(29);
    expect(infer(model, cells, 1, { layers: parseRyoko(aux), probabilities })).toEqual(
        infer(model, cells, 1),
    );
    expect(probabilities.reduce((a, b) => a + b)).toBeCloseTo(1);
});

function sample(count: number) {
    const p = new Float32Array(81 * 29);
    const extra = p.slice();
    for (let i = 0; i < 81; i++) {
        const kind = [3, 1, 4, 5, 6, 7, 17, 18][i] ?? 28;
        const j = ((i + 63) % 81) * 29;
        p[j + kind] = 1;
        extra[j + (i < count ? 2 : 28)] = 1;
    }
    p[63 * 29 + 3] = 0.6;
    p[63 * 29 + 2] = 0.4;
    return { p, extra };
}
it("書体が一致する駒が少ない盤を維持する", () => {
    const { p, extra } = sample(4);
    expect(reviewRyoko(p, extra)).toEqual(decode(p));
    p.fill(0, 66 * 29, 71 * 29);
    for (let i = 66; i <= 70; i++) p[i * 29 + 28] = 1;
    expect(reviewRyoko(p, extra)).toEqual(decode(p));
});
it("低信頼の升だけを再判定し、元の確認印を残す", () => {
    const { p, extra } = sample(5);
    const b = reviewRyoko(p, extra);
    expect(b[63]).toMatchObject({ piece: "N", doubtful: true });
    expect(b[64]).toEqual(decode(p)[64]);
    extra[63 * 29 + 2] = 0;
    extra[63 * 29 + 3] = 1;
    expect(reviewRyoko(p, extra)[63]).toMatchObject({ piece: "S", doubtful: true });
    extra[63 * 29 + 3] = 0;
    extra[63 * 29 + 28] = 1;
    expect(reviewRyoko(p, extra)).toEqual(decode(p));
});

it("駒数制約で対象外の角を変更する場合は元の盤を維持する", () => {
    const { p, extra } = sample(5);
    // 66 と 71 に角がある。63 の銀を角にすると、書体不一致の 71 が制約で動く。
    p[71 * 29 + 28] = 0;
    p[71 * 29 + 5] = 0.8;
    p[71 * 29 + 3] = 0.2;
    extra[63 * 29 + 2] = 0;
    extra[63 * 29 + 5] = 1;
    extra[68 * 29 + 2] = 1;
    extra[68 * 29 + 28] = 0;
    const blended = p.slice();
    blended[63 * 29 + 3] = 0.09;
    blended[63 * 29 + 2] = 0.06;
    blended[63 * 29 + 5] = 0.85;
    expect(decode(blended)[71].piece).toBe("S");
    expect(reviewRyoko(p, extra)).toEqual(decode(p));
});

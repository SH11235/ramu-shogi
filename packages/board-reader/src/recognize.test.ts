import { expect, it } from "vitest";
import { parseModel } from "./cnn";
import weights from "./model.bin?url&inline";
import { decode, recognize } from "./recognize";
import type { Pixels } from "./types";

const model = parseModel(await (await fetch(weights)).arrayBuffer());
function white(width: number, height: number): Pixels {
    return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
}
function diagram() {
    const img = white(320, 320);
    function rect(x: number, y: number, w: number, h: number) {
        for (let j = y; j < y + h; j++)
            for (let i = x; i < x + w; i++) {
                const p = (j * 320 + i) * 4;
                img.data.fill(0, p, p + 3);
            }
    }
    for (let i = 16; i <= 304; i += 32) {
        rect(i, 16, 1, 289);
        rect(16, i, 289, 1);
    }
    const glyph = [
        "0001000",
        "0001110",
        "0101000",
        "1111111",
        "0001000",
        "0101010",
        "1001001",
        "0010010",
        "0000100",
        "0011000",
        "1100000",
    ];
    glyph.forEach((row, y) => {
        [...row].forEach((v, x) => {
            if (v === "1") rect(121 + x * 2, 181 + y * 2, 2, 2);
        });
    });
    return img;
}
it("格子がない画像を除外する", () => {
    const stripes = white(256, 256);
    for (let i = 0; i < stripes.data.length; i += 64) stripes.data.fill(0, i, i + 3);
    for (const img of [stripes, white(320, 320), white(1, 1), white(2, 12000), white(12000, 2)])
        expect(recognize(img, model)).toEqual({ ok: false, reason: "noBoard" });
});
it("画像の向きのまま読み、同じ枠で再現できる", () => {
    const img = diagram();
    const first = recognize(img, model);
    if (!first.ok) throw Error(first.reason);
    expect(first.reading.squares).toHaveLength(81);
    expect(first.reading.squares[48].piece).toBe("P");
    expect(recognize(img, model, first.reading.corners)).toEqual(first);
    const pixels = new Uint32Array(img.data.buffer);
    pixels.reverse();
    const rotated = recognize(img, model);
    if (!rotated.ok) throw Error(rotated.reason);
    expect(rotated.reading.squares[32].piece).toBe("p");
    expect(rotated.reading.squares[48].piece).toBe("");
});
it("格子がなくても手で指定した四隅を使う", () => {
    const corners = [
        [10, 5],
        [300, 10],
        [310, 300],
        [0, 310],
    ] as const;
    const result = recognize(white(320, 320), model, corners);
    if (!result.ok) throw Error(result.reason);
    expect(result.reading.corners).toEqual(corners);
    expect(result.reading.squares.every((s) => s.piece === "" && s.choices.length === 3)).toBe(
        true,
    );
});
it("補正しても確率順を保ち、0.75未満と補正した升に印を付ける", () => {
    const probabilities = new Float32Array(81 * 29);
    for (let i = 0; i < 81; i++) probabilities[i * 29 + 28] = 1;
    probabilities.set([0.96, 0, 0, 0, 0.03], 0);
    probabilities[28] = 0.01;
    probabilities[29 + 28] = 0.75;
    probabilities[58 + 28] = 0.749;
    const squares = decode(probabilities);
    expect(squares[0]).toEqual({ piece: "G", choices: ["P", "G", ""], doubtful: true });
    expect(squares[1].doubtful).toBe(false);
    expect(squares[2].doubtful).toBe(true);
});
it("四隅が重なった枠では推論しない", () => {
    expect(
        recognize(white(320, 320), model, [
            [0, 0],
            [0, 0],
            [320, 320],
            [0, 320],
        ]),
    ).toEqual({ ok: false, reason: "noBoard" });
});
